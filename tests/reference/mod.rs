//! A second cloth solver, written from the XPBD and isometric bending papers.
//!
//! It shares positions, indices and settings with the library but none of its code, and it
//! rebuilds every edge, hinge and bending matrix from the mesh. It favours clarity over speed.

use cloth_lab::{FixedStepConfig, Vec3};

type P = [f64; 3];

fn add(a: P, b: P, scale: f64) -> P {
    [
        a[0] + b[0] * scale,
        a[1] + b[1] * scale,
        a[2] + b[2] * scale,
    ]
}
fn sub(a: P, b: P) -> P {
    add(a, b, -1.0)
}
fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: P, b: P) -> P {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn point(value: Vec3) -> P {
    [value.x, value.y, value.z]
}

struct Hinge {
    /// Shared edge, then the two corners across from it.
    corners: [usize; 4],
    /// Weights whose weighted sum of corners is the curvature of the fold.
    weights: [f64; 4],
}

pub struct ReferenceCloth {
    pub now: Vec<P>,
    before: Vec<P>,
    inverse_mass: Vec<f64>,
    edges: Vec<(usize, usize, f64)>,
    hinges: Vec<Hinge>,
    stretch_compliance: f64,
    bending_compliance: f64,
}

impl ReferenceCloth {
    pub fn new(
        positions: &[Vec3],
        triangles: &[[usize; 3]],
        pinned: &[usize],
        mass: f64,
        stretch_compliance: f64,
        bending_compliance: f64,
    ) -> Self {
        let now: Vec<P> = positions.iter().copied().map(point).collect();
        let mut edges = Vec::new();
        for a in 0..now.len() {
            for b in a + 1..now.len() {
                if triangles.iter().any(|t| t.contains(&a) && t.contains(&b)) {
                    let gap = sub(now[a], now[b]);
                    edges.push((a, b, dot(gap, gap).sqrt()));
                }
            }
        }
        let mut hinges = Vec::new();
        // The order in which hinges are solved is part of the solver's contract: a hinge is
        // complete once its second triangle appears.
        for (second, triangle) in triangles.iter().enumerate() {
            for corner in 0..3 {
                let (from, to) = (triangle[corner], triangle[(corner + 1) % 3]);
                let first = triangles[..second]
                    .iter()
                    .find(|t| t.contains(&from) && t.contains(&to));
                if let Some(first) = first {
                    let across = |t: &[usize; 3]| {
                        *t.iter()
                            .find(|&&v| v != from && v != to)
                            .expect("third corner")
                    };
                    hinges.push(Hinge::new(
                        &now,
                        [to, from, across(first), across(triangle)],
                    ));
                }
            }
        }
        let inverse_mass = (0..now.len())
            .map(|index| {
                if pinned.contains(&index) {
                    0.0
                } else {
                    1.0 / mass
                }
            })
            .collect();
        Self {
            before: now.clone(),
            now,
            inverse_mass,
            edges,
            hinges,
            stretch_compliance,
            bending_compliance,
        }
    }

    pub fn step(&mut self, config: FixedStepConfig) {
        let dt2 = config.delta_seconds * config.delta_seconds;
        let gravity = point(config.gravity);
        for index in 0..self.now.len() {
            let start = self.now[index];
            if self.inverse_mass[index] > 0.0 {
                let velocity = sub(start, self.before[index]);
                self.now[index] = add(add(start, velocity, config.velocity_damping), gravity, dt2);
            }
            self.before[index] = start;
        }
        let mut edge_push = vec![0.0; self.edges.len()];
        let mut hinge_push = vec![0.0; self.hinges.len()];
        for _ in 0..config.solver_iterations {
            for (&(a, b, rest), push) in self.edges.iter().zip(&mut edge_push) {
                let gap = sub(self.now[a], self.now[b]);
                let length = dot(gap, gap).sqrt();
                let direction = gap.map(|v| v / length);
                correct(
                    &mut self.now,
                    &self.inverse_mass,
                    &[(a, direction), (b, direction.map(|v| -v))],
                    length - rest,
                    self.stretch_compliance / dt2,
                    push,
                );
            }
            for (hinge, push) in self.hinges.iter().zip(&mut hinge_push) {
                let mut curvature = [0.0; 3];
                for (&corner, &weight) in hinge.corners.iter().zip(&hinge.weights) {
                    curvature = add(curvature, self.now[corner], weight);
                }
                let gradients: Vec<_> = hinge
                    .corners
                    .iter()
                    .zip(&hinge.weights)
                    .map(|(&corner, &weight)| (corner, curvature.map(|v| v * weight)))
                    .collect();
                correct(
                    &mut self.now,
                    &self.inverse_mass,
                    &gradients,
                    0.5 * dot(curvature, curvature),
                    self.bending_compliance / dt2,
                    push,
                );
            }
        }
    }
}

impl Hinge {
    fn new(now: &[P], corners: [usize; 4]) -> Self {
        let [a, b, c, d] = corners.map(|index| now[index]);
        let area = |p: P, q: P, r: P| {
            let normal = cross(sub(q, p), sub(r, p));
            dot(normal, normal).sqrt() / 2.0
        };
        // Cotangent of the angle at `apex` between the directions to `p` and `q`.
        let cot = |apex: P, p: P, q: P| {
            let (p, q) = (sub(p, apex), sub(q, apex));
            let normal = cross(p, q);
            dot(p, q) / dot(normal, normal).sqrt()
        };
        let (a_in_c, a_in_d) = (cot(a, b, c), cot(a, b, d));
        let (b_in_c, b_in_d) = (cot(b, a, c), cot(b, a, d));
        let scale = (3.0 / (2.0 * (area(a, b, c) + area(a, b, d)))).sqrt();
        Self {
            corners,
            weights: [
                b_in_c + b_in_d,
                a_in_c + a_in_d,
                -(a_in_c + b_in_c),
                -(a_in_d + b_in_d),
            ]
            .map(|weight| weight * scale),
        }
    }
}

/// One XPBD correction: equations 17 and 18 of the paper.
fn correct(
    now: &mut [P],
    inverse_mass: &[f64],
    gradients: &[(usize, P)],
    error: f64,
    softness: f64,
    push: &mut f64,
) {
    let resistance: f64 = gradients
        .iter()
        .map(|&(index, gradient)| inverse_mass[index] * dot(gradient, gradient))
        .sum::<f64>()
        + softness;
    if resistance <= f64::EPSILON {
        return;
    }
    let change = (-error - softness * *push) / resistance;
    *push += change;
    for &(index, gradient) in gradients {
        now[index] = add(now[index], gradient, inverse_mass[index] * change);
    }
}

/// Closest distance from a point to a triangle: the smallest of the distances to the three edges
/// and, if the foot of the perpendicular is inside, to the plane.
pub fn distance_to_triangle(p: Vec3, triangle: [Vec3; 3]) -> f64 {
    let p = point(p);
    let corners = triangle.map(point);
    let mut best = f64::INFINITY;
    for corner in 0..3 {
        let (from, to) = (corners[corner], corners[(corner + 1) % 3]);
        let edge = sub(to, from);
        let along = (dot(sub(p, from), edge) / dot(edge, edge)).clamp(0.0, 1.0);
        let gap = sub(p, add(from, edge, along));
        best = best.min(dot(gap, gap).sqrt());
    }
    let normal = cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]));
    let inside = (0..3).all(|corner| {
        let (from, to) = (corners[corner], corners[(corner + 1) % 3]);
        dot(cross(sub(to, from), sub(p, from)), normal) >= 0.0
    });
    if inside {
        best = best.min((dot(sub(p, corners[0]), normal) / dot(normal, normal).sqrt()).abs());
    }
    best
}
