//! Properties that hold for every cloth, checked on seeded random meshes and settings.

mod reference;

use cloth_lab::{
    CapsuleCollider, ClothCollider, ContactConfig, FixedStepConfig, GarmentImporter,
    GlbGarmentImporter, ObjGarmentImporter, SelfCollisionConfig, SelfCollisionParticle,
    SphereCollider, TriangleMeshCloth, TriangleMeshClothConfig, Vec3,
    solve_vertex_triangle_self_collision,
};
use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use reference::{ReferenceCloth, distance_to_triangle, point};

const SEED: u64 = 0xC107;

fn seeded(cases: u32) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(SEED),
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

#[derive(Clone, Debug)]
struct Sheet {
    positions: Vec<Vec3>,
    triangles: Vec<[usize; 3]>,
}

fn vector(range: f64) -> impl Strategy<Value = Vec3> {
    [-range..range, -range..range, -range..range].prop_map(|[x, y, z]| Vec3::new(x, y, z))
}

/// A sheet of 2 to 5 by 2 to 5 points, each moved a little, with either diagonal per cell.
fn sheets() -> impl Strategy<Value = Sheet> {
    (2_usize..=5, 2_usize..=5).prop_flat_map(|(columns, rows)| {
        (
            prop::collection::vec(vector(0.02), columns * rows),
            prop::collection::vec(any::<bool>(), (columns - 1) * (rows - 1)),
        )
            .prop_map(move |(offsets, diagonals)| {
                let positions = offsets
                    .into_iter()
                    .enumerate()
                    .map(|(index, offset)| {
                        let (row, column) = (index / columns, index % columns);
                        Vec3::new(column as f64 * 0.1, 0.0, row as f64 * 0.1) + offset
                    })
                    .collect();
                let triangles = diagonals
                    .into_iter()
                    .enumerate()
                    .flat_map(|(cell, diagonal)| {
                        let a = cell / (columns - 1) * columns + cell % (columns - 1);
                        let (b, c, d) = (a + 1, a + columns, a + columns + 1);
                        if diagonal {
                            [[a, c, b], [b, c, d]]
                        } else {
                            [[a, c, d], [a, d, b]]
                        }
                    })
                    .collect();
                Sheet {
                    positions,
                    triangles,
                }
            })
    })
}

fn materials() -> impl Strategy<Value = TriangleMeshClothConfig> {
    (0.1..4.0, 0.0..1.0e-4, 0.0..1.0e-1).prop_map(
        |(particle_mass, stretch_compliance, bending_compliance)| TriangleMeshClothConfig {
            particle_mass,
            stretch_compliance,
            bending_compliance,
        },
    )
}

fn steps() -> impl Strategy<Value = FixedStepConfig> {
    (vector(12.0), 1_usize..=8, 0.9..=1.0).prop_map(
        |(gravity, solver_iterations, velocity_damping)| FixedStepConfig {
            delta_seconds: 1.0 / 60.0,
            gravity,
            solver_iterations,
            velocity_damping,
        },
    )
}

fn cloth(sheet: &Sheet, material: TriangleMeshClothConfig) -> TriangleMeshCloth {
    TriangleMeshCloth::new(&sheet.positions, &sheet.triangles, material).expect("valid sheet")
}

fn distance(a: Vec3, b: Vec3) -> f64 {
    (a - b).length()
}

fn center(cloth: &TriangleMeshCloth) -> Vec3 {
    let particles = cloth.particles();
    particles
        .iter()
        .fold(Vec3::ZERO, |sum, particle| sum + particle.position())
        / particles.len() as f64
}

/// One triangle whose edges give way to everything, so its corners move on their own.
fn loose_points(corners: [Vec3; 3]) -> TriangleMeshCloth {
    TriangleMeshCloth::new(
        &corners,
        &[[0, 1, 2]],
        TriangleMeshClothConfig {
            particle_mass: 1.0,
            stretch_compliance: 1.0e30,
            bending_compliance: 0.0,
        },
    )
    .expect("valid triangle")
}

proptest! {
    #![proptest_config(seeded(192))]

    #[test]
    fn agrees_with_an_independent_solver(
        sheet in sheets(),
        material in materials(),
        step in steps(),
        pins in prop::collection::vec(any::<prop::sample::Index>(), 0..3),
    ) {
        let pins: Vec<usize> = pins.iter().map(|pin| pin.index(sheet.positions.len())).collect();
        let mut cloth = cloth(&sheet, material);
        for &pin in &pins {
            cloth.pin(pin).unwrap();
        }
        let mut reference = ReferenceCloth::new(
            &sheet.positions,
            &sheet.triangles,
            &pins,
            material.particle_mass,
            material.stretch_compliance,
            material.bending_compliance,
        );
        for _ in 0..20 {
            cloth.step(step).unwrap();
            reference.step(step);
        }
        for (particle, expected) in cloth.particles().iter().zip(&reference.now) {
            for (actual, expected) in point(particle.position()).iter().zip(expected) {
                prop_assert!((actual - expected).abs() < 1.0e-9, "{actual} is not {expected}");
            }
        }
    }

    #[test]
    fn the_center_of_free_cloth_falls_like_a_single_point(
        sheet in sheets(),
        material in materials(),
        step in steps(),
    ) {
        let mut cloth = cloth(&sheet, material);
        let (mut now, mut before) = (center(&cloth), center(&cloth));
        for _ in 0..30 {
            cloth.step(step).unwrap();
            let next = now + (now - before) * step.velocity_damping
                + step.gravity * (step.delta_seconds * step.delta_seconds);
            (before, now) = (now, next);
        }
        prop_assert!(distance(center(&cloth), now) < 1.0e-9);
    }

    #[test]
    fn moving_the_scene_moves_the_result(
        sheet in sheets(),
        material in materials(),
        step in steps(),
        offset in vector(4.0),
    ) {
        let moved = Sheet {
            positions: sheet.positions.iter().map(|&position| position + offset).collect(),
            triangles: sheet.triangles.clone(),
        };
        let (mut here, mut there) = (cloth(&sheet, material), cloth(&moved, material));
        let ball = |center| ClothCollider::Sphere(SphereCollider { center, radius: 0.1, thickness: 0.01 });
        let contact = ContactConfig { friction_coefficient: 0.4 };
        for _ in 0..10 {
            here.step_with_contacts(step, &[ball(Vec3::ZERO)], contact).unwrap();
            there.step_with_contacts(step, &[ball(offset)], contact).unwrap();
        }
        for (a, b) in here.particles().iter().zip(there.particles()) {
            prop_assert!(distance(a.position() + offset, b.position()) < 1.0e-7);
        }
    }

    #[test]
    fn no_free_point_stays_inside_an_obstacle(
        sheet in sheets(),
        material in materials(),
        step in steps(),
        start in vector(0.4),
        axis in vector(0.5),
        radius in 0.05_f64..0.3,
        friction_coefficient in 0.0..1.0,
        round in any::<bool>(),
    ) {
        prop_assume!(axis.length() > 0.05);
        let end = start + axis;
        let collider = if round {
            ClothCollider::Sphere(SphereCollider { center: start, radius, thickness: 0.02 })
        } else {
            ClothCollider::Capsule(CapsuleCollider { start, end, radius, thickness: 0.02 })
        };
        let mut cloth = cloth(&sheet, material);
        for _ in 0..12 {
            cloth.step_with_contacts(step, &[collider], ContactConfig { friction_coefficient }).unwrap();
            for particle in cloth.particles() {
                let position = particle.position();
                // Brute force along the axis instead of the solver's closest point formula.
                let gap = (0..=if round { 0 } else { 2000 })
                    .map(|part| distance(position, start + axis * (f64::from(part) / 2000.0)))
                    .fold(f64::INFINITY, f64::min);
                prop_assert!(gap > radius + 0.02 - 1.0e-9, "{gap} is inside {}", radius + 0.02);
            }
        }
    }

    #[test]
    fn a_fast_point_never_jumps_through_a_ball(
        from in vector(1.0),
        to in vector(1.0),
        radius in 0.05_f64..0.3,
    ) {
        let reach = radius + 0.01;
        prop_assume!(from.length() > reach + 1.0e-6 && distance(from, to) > 1.0e-3);
        // Independent of the solver: sample the whole path.
        let nearest: f64 = (0..=4000)
            .map(|part| (from + (to - from) * (f64::from(part) / 4000.0)).length())
            .fold(f64::INFINITY, f64::min);
        prop_assume!((nearest - reach).abs() > 1.0e-3);
        let far = Vec3::new(50.0, 50.0, 50.0);
        let mut points = loose_points([from, far, far + Vec3::new(1.0, 0.0, 0.0)]);
        let delta_seconds = 1.0 / 60.0;
        let step = FixedStepConfig {
            delta_seconds,
            gravity: (to - from) / (delta_seconds * delta_seconds),
            solver_iterations: 1,
            velocity_damping: 1.0,
        };
        let ball = ClothCollider::Sphere(SphereCollider { center: Vec3::ZERO, radius, thickness: 0.01 });
        let report = points.step_with_contacts(step, &[ball], ContactConfig::default()).unwrap();
        prop_assert_eq!(report.collision_projections, usize::from(nearest < reach));
        let end = points.particles()[0].position();
        if nearest < reach {
            prop_assert!((end.length() - reach).abs() < 1.0e-9, "not on the surface");
        } else {
            prop_assert!(distance(end, to) < 1.0e-9, "moved without contact");
        }
    }

    #[test]
    fn a_resting_point_never_slips_through_an_obstacle(
        outward in vector(1.0),
        across in vector(1.0),
        radius in 0.05_f64..0.3,
        round in any::<bool>(),
    ) {
        prop_assume!(outward.length() > 0.1);
        let reach = radius + 0.01;
        let direction = outward / outward.length();
        // Rounding puts about half of these points a hair inside the surface.
        let from = direction * reach;
        // A step that enters the ball and leaves it on another side.
        let chord = across - direction * (across.x * direction.x + across.y * direction.y + across.z * direction.z);
        prop_assume!(chord.length() > 0.1);
        let to = from + chord / chord.length() * (reach * 2.0) - direction * (reach * 0.5);
        let far = Vec3::new(50.0, 50.0, 50.0);
        let mut points = loose_points([from, far, far + Vec3::new(1.0, 0.0, 0.0)]);
        let delta_seconds = 1.0 / 60.0;
        let step = FixedStepConfig {
            delta_seconds,
            gravity: (to - from) / (delta_seconds * delta_seconds),
            solver_iterations: 1,
            velocity_damping: 1.0,
        };
        let collider = if round {
            ClothCollider::Sphere(SphereCollider { center: Vec3::ZERO, radius, thickness: 0.01 })
        } else {
            // Starts at the origin and points away, so near it the capsule is the same ball.
            ClothCollider::Capsule(CapsuleCollider {
                start: Vec3::ZERO,
                end: direction * -1.0,
                radius,
                thickness: 0.01,
            })
        };
        points.step_with_contacts(step, &[collider], ContactConfig::default()).unwrap();
        let end = points.particles()[0].position();
        prop_assert!(distance(end, from) < 1.0e-6, "moved {} through the obstacle", distance(end, from));
    }

    #[test]
    fn friction_takes_away_sliding_in_proportion_to_the_pressure(
        outward in vector(1.0),
        across in vector(1.0),
        depth in 0.001_f64..0.05,
        slide in 0.0_f64..0.05,
        friction_coefficient in 0.0_f64..=1.0,
    ) {
        prop_assume!(outward.length() > 0.1);
        let up = outward / outward.length();
        let dot = |a: Vec3, b: Vec3| a.x * b.x + a.y * b.y + a.z * b.z;
        let side = across - up * dot(across, up);
        prop_assume!(side.length() > 0.1);
        let side = side / side.length();
        let reach = 0.31;
        // Pressed straight down under the surface at `up`, coming from further along the side.
        let end = up * (reach - depth);
        let start = up * (reach + 0.01) - side * slide;
        let far = Vec3::new(50.0, 50.0, 50.0);
        let mut points = loose_points([start, far, far + Vec3::new(1.0, 0.0, 0.0)]);
        let delta_seconds = 1.0 / 60.0;
        let step = FixedStepConfig {
            delta_seconds,
            gravity: (end - start) / (delta_seconds * delta_seconds),
            solver_iterations: 1,
            velocity_damping: 1.0,
        };
        let ball = ClothCollider::Sphere(SphereCollider { center: Vec3::ZERO, radius: 0.3, thickness: 0.01 });
        points.step_with_contacts(step, &[ball], ContactConfig { friction_coefficient }).unwrap();
        let point = points.particles()[0];
        prop_assert!(distance(point.position(), up * reach) < 1.0e-9, "friction moved the point");
        let kept = dot(point.position() - point.previous_position(), side);
        let expected = (slide - friction_coefficient * depth).max(0.0);
        prop_assert!((kept - expected).abs() < 1.0e-9, "slides {kept}, not {expected}");
    }

    #[test]
    fn self_collision_reacts_exactly_when_brute_force_finds_a_contact(
        sheet in sheets(),
        gap in 0.0_f64..0.12,
        shift in vector(0.03),
        thickness in 0.01_f64..0.08,
    ) {
        // Two copies of the sheet above each other.
        let below = sheet.positions.len();
        let mut points: Vec<Vec3> = sheet.positions.clone();
        points.extend(sheet.positions.iter().map(|&p| p + shift + Vec3::new(0.0, gap, 0.0)));
        let mut triangles = sheet.triangles.clone();
        triangles.extend(sheet.triangles.iter().map(|triangle| triangle.map(|corner| corner + below)));
        let neighbors = |a: usize, b: usize| triangles.iter().any(|t| t.contains(&a) && t.contains(&b));
        let nearest: f64 = (0..points.len())
            .flat_map(|vertex| triangles.iter().map(move |triangle| (vertex, triangle)))
            .filter(|(vertex, triangle)| !triangle.iter().any(|&corner| neighbors(*vertex, corner)))
            .map(|(vertex, triangle)| distance_to_triangle(points[vertex], triangle.map(|corner| points[corner])))
            .fold(f64::INFINITY, f64::min);
        prop_assume!((nearest - thickness).abs() > 1.0e-9);

        let mut particles: Vec<_> = points
            .iter()
            .map(|&position| SelfCollisionParticle { position, inverse_mass: 1.0 })
            .collect();
        let report = solve_vertex_triangle_self_collision(
            &mut particles,
            &triangles,
            SelfCollisionConfig { thickness },
        )
        .unwrap();
        prop_assert_eq!(report.projections > 0, nearest < thickness);
        prop_assert!(report.narrow_phase_tests + report.adjacency_exclusions == report.vertex_triangle_candidates);
        // Pushing apart is mutual, so the center stays.
        let sum = |positions: &mut dyn Iterator<Item = Vec3>| positions.fold(Vec3::ZERO, |a, b| a + b);
        let drift = sum(&mut particles.iter().map(|p| p.position)) - sum(&mut points.iter().copied());
        prop_assert!(drift.length() < 1.0e-9);
    }

    #[test]
    fn a_written_obj_file_reads_back_as_the_same_mesh(sheet in sheets()) {
        use std::fmt::Write as _;
        let mut file = String::from("# sheet\n");
        for position in &sheet.positions {
            writeln!(file, "v {} {} {}", position.x, position.y, position.z).unwrap();
        }
        for triangle in &sheet.triangles {
            writeln!(file, "f {} {} {}", triangle[0] + 1, triangle[1] + 1, triangle[2] + 1).unwrap();
        }
        let asset = ObjGarmentImporter.import(file.as_bytes()).unwrap();
        prop_assert_eq!(asset.positions(), &sheet.positions[..]);
        prop_assert_eq!(asset.triangles(), &sheet.triangles[..]);
    }

    #[test]
    fn broken_files_are_refused_without_a_crash(
        text in "([vf#o] ?[-0-9./ e]{0,12}\n){0,12}",
        bytes in prop::collection::vec(any::<u8>(), 0..64),
        header in any::<bool>(),
    ) {
        let _ = ObjGarmentImporter.import(text.as_bytes());
        let _ = ObjGarmentImporter.import(&bytes);
        let mut binary = if header { b"glTF\x02\x00\x00\x00".to_vec() } else { Vec::new() };
        binary.extend(bytes);
        prop_assert!(GlbGarmentImporter.import(&binary).is_err());
    }
}
