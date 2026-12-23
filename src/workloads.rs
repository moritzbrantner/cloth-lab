//! Named cost workloads. CI, the evidence script and the site all run this code, so a visitor's
//! browser has to arrive at the committed counts.

use crate::{
    ClothCollider, ContactConfig, FixedStepConfig, SelfCollisionConfig, SphereCollider,
    TriangleMeshCloth, TriangleMeshClothConfig, Vec3,
};

const SEED: u64 = 0xC107;
const PASSES: usize = 8;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Workload {
    /// A sheet hanging from two corners, solved with a growing number of passes per step.
    Passes,
    /// The same square of cloth on a ball, cut into more and more points.
    Drape,
    /// Two sheets, one above the other, that must not pass through each other or the ball.
    Layers,
}

/// Counts for one run. They depend only on the workload and its size, never on the machine.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct WorkloadCost {
    /// Useful work: every point moved forward by one step.
    pub point_steps: u64,
    pub constraint_solves: u64,
    pub contact_projections: u64,
    /// Point and triangle pairs a search without a broad phase would look at.
    pub possible_pairs: u64,
    pub broad_phase_pairs: u64,
    pub narrow_phase_tests: u64,
    pub self_collision_projections: u64,
    /// Largest stretch of any edge in any step, in micrometres.
    pub stretch_error_um: u64,
}

impl WorkloadCost {
    #[must_use]
    pub fn counters(self) -> [(&'static str, u64); 8] {
        [
            ("point_steps", self.point_steps),
            ("constraint_solves", self.constraint_solves),
            ("contact_projections", self.contact_projections),
            ("possible_pairs", self.possible_pairs),
            ("broad_phase_pairs", self.broad_phase_pairs),
            ("narrow_phase_tests", self.narrow_phase_tests),
            (
                "self_collision_projections",
                self.self_collision_projections,
            ),
            ("stretch_error_um", self.stretch_error_um),
        ]
    }
}

impl Workload {
    pub const ALL: [Self; 3] = [Self::Passes, Self::Drape, Self::Layers];

    #[must_use]
    pub const fn id(self) -> &'static str {
        match self {
            Self::Passes => "passes",
            Self::Drape => "drape",
            Self::Layers => "layers",
        }
    }

    #[must_use]
    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|workload| workload.id() == id)
    }

    /// Passes per step for `Passes`, points along one side for the others.
    #[must_use]
    pub const fn sizes(self) -> &'static [usize] {
        match self {
            Self::Passes => &[1, 2, 4, 8, 16, 32],
            Self::Drape => &[8, 16, 24, 32, 40],
            Self::Layers => &[6, 10, 14, 18, 22],
        }
    }

    #[must_use]
    pub const fn seed(self) -> Option<u64> {
        match self {
            Self::Layers => Some(SEED),
            _ => None,
        }
    }

    /// Runs the workload once.
    ///
    /// # Panics
    ///
    /// Panics if `size` is smaller than two points along a side, or no pass.
    #[must_use]
    pub fn run(self, size: usize) -> WorkloadCost {
        match self {
            Self::Passes => {
                let mut cloth = sheets(16, 1);
                cloth.pin(0).expect("first corner");
                cloth.pin(15).expect("second corner");
                measure(cloth, 90, size, &[], None)
            }
            Self::Drape => measure(sheets(size, 1), 60, PASSES, &[ball()], None),
            Self::Layers => measure(
                sheets(size, 2),
                30,
                PASSES,
                &[ball()],
                Some(SelfCollisionConfig { thickness: 0.015 }),
            ),
        }
    }
}

fn ball() -> ClothCollider {
    ClothCollider::Sphere(SphereCollider {
        center: Vec3::new(0.0, -0.32, 0.0),
        radius: 0.3,
        thickness: 0.01,
    })
}

/// Square sheets of one metre, two centimetres apart, with seeded wrinkles.
fn sheets(side: usize, layers: usize) -> TriangleMeshCloth {
    let mut state = SEED;
    let mut wrinkle = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % 1_000) as f64 * 5.0e-6
    };
    let spacing = 1.0 / (side - 1) as f64;
    let mut positions = Vec::new();
    let mut triangles = Vec::new();
    for layer in 0..layers {
        let first = positions.len();
        for row in 0..side {
            for column in 0..side {
                positions.push(Vec3::new(
                    column as f64 * spacing - 0.5,
                    layer as f64 * 0.02 + wrinkle(),
                    row as f64 * spacing - 0.5,
                ));
                if row + 1 < side && column + 1 < side {
                    let a = first + row * side + column;
                    triangles.push([a, a + side, a + 1]);
                    triangles.push([a + 1, a + side, a + side + 1]);
                }
            }
        }
    }
    TriangleMeshCloth::new(
        &positions,
        &triangles,
        TriangleMeshClothConfig {
            // The whole sheet weighs the same at every size.
            particle_mass: 0.2 / (side * side) as f64,
            stretch_compliance: 1.0e-7,
            bending_compliance: 1.0e-3,
        },
    )
    .expect("workload meshes are valid")
}

fn measure(
    mut cloth: TriangleMeshCloth,
    steps: u64,
    passes: usize,
    colliders: &[ClothCollider],
    self_collision: Option<SelfCollisionConfig>,
) -> WorkloadCost {
    let config = FixedStepConfig {
        delta_seconds: 1.0 / 60.0,
        gravity: Vec3::new(0.0, -9.81, 0.0),
        solver_iterations: passes,
        velocity_damping: 0.995,
    };
    let contact = ContactConfig {
        friction_coefficient: 0.3,
    };
    let points = cloth.particles().len() as u64;
    let constraints =
        (cloth.stretch_constraints().len() + cloth.bending_constraints().len()) as u64;
    let mut cost = WorkloadCost {
        point_steps: points * steps,
        constraint_solves: constraints * passes as u64 * steps,
        ..WorkloadCost::default()
    };
    if self_collision.is_some() {
        cost.possible_pairs = points * cloth.triangles().len() as u64 * passes as u64 * steps;
    }
    let mut stretch_error = 0.0_f64;
    for _ in 0..steps {
        let report = if let Some(self_collision) = self_collision {
            let report = cloth
                .step_with_contacts_and_self_collision(config, colliders, contact, self_collision)
                .expect("workload steps are valid");
            let found = report.self_collision;
            cost.broad_phase_pairs += found.vertex_triangle_candidates as u64;
            cost.narrow_phase_tests += found.narrow_phase_tests as u64;
            cost.self_collision_projections += found.projections as u64;
            report.solver
        } else {
            cloth
                .step_with_contacts(config, colliders, contact)
                .expect("workload steps are valid")
        };
        cost.contact_projections += report.collision_projections as u64;
        stretch_error = stretch_error.max(report.max_stretch_error);
    }
    cost.stretch_error_um = (stretch_error * 1.0e6).round() as u64;
    cost
}
