//! Prints the counts of every cost workload as JSON.
//!
//! No value is a time, so the output is the same on every machine. `scripts/performance.py`
//! compares it with `.performance/results.json`.

use cloth_lab::Workload;
use serde_json::{Map, Value, json};

fn main() {
    let workloads: Vec<Value> = Workload::ALL
        .into_iter()
        .map(|workload| {
            let results: Vec<Value> = workload
                .sizes()
                .iter()
                .map(|&size| {
                    let mut row = Map::from_iter([("size".to_owned(), json!(size))]);
                    for (name, value) in workload.run(size).counters() {
                        row.insert(name.to_owned(), json!(value));
                    }
                    Value::Object(row)
                })
                .collect();
            json!({ "id": workload.id(), "seed": workload.seed(), "results": results })
        })
        .collect();
    println!(
        "{}",
        serde_json::to_string_pretty(&workloads).expect("results are valid JSON")
    );
}
