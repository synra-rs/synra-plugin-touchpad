//! Stateful gesture actions; only Wasm can call the gated input-session host import.
use crate::controller::Touchpad;
use serde_json::Value;
use std::sync::{Mutex, OnceLock};
use synra_plugin_sdk::{Error, Outcome, exports, host};

static CONTROLLER: OnceLock<Mutex<Touchpad>> = OnceLock::new();
struct Plugin;

fn channel(request: Value) -> Result<Value, String> {
    match host::input_session(&request.to_string()) {
        Outcome::Ok(json) => serde_json::from_str(&json).map_err(|error| error.to_string()),
        Outcome::Err(error) => Err(format!("{}: {}", error.code, error.message)),
    }
}

fn failed(message: String) -> Outcome {
    Outcome::Err(Error {
        code: "inputFailed".to_owned(),
        message,
        details: None,
    })
}

impl exports::synra::plugin::lifecycle::Guest for Plugin {
    fn activate(_config_json: String) -> Outcome {
        CONTROLLER.get_or_init(|| Mutex::new(Touchpad::default()));
        host::action_declare(
            "touchpad",
            r#"{"type":"object","properties":{"op":{"type":"string"}},"required":["op"]}"#,
        )
    }
    fn deactivate() {
        if let Some(controller) = CONTROLLER.get()
            && let Ok(mut controller) = controller.lock()
        {
            controller.disconnect(&mut channel);
        }
    }
    fn migrate(_from: String, _to: String) -> Outcome {
        Outcome::Ok(String::new())
    }
    fn on_tick(_tick: String) -> Outcome {
        Outcome::Ok(String::new())
    }
    fn on_event(_event: String) -> Outcome {
        failed("no event handler".to_owned())
    }
}

impl exports::synra::plugin::share::Guest for Plugin {
    fn can_handle(_item: String) -> String {
        r#"{"handled":false}"#.to_owned()
    }
    fn execute(_action: String, _args: String) -> Outcome {
        failed("no share action".to_owned())
    }
}

impl exports::synra::plugin::actions::Guest for Plugin {
    fn invoke(name: String, args: String) -> Outcome {
        if name != "touchpad" {
            return failed("unknown action".to_owned());
        }
        let controller = CONTROLLER
            .get_or_init(|| Mutex::new(Touchpad::default()))
            .lock();
        let Ok(mut controller) = controller else {
            return failed("controller state is unavailable".to_owned());
        };
        match controller.invoke(&args, channel) {
            Ok(value) => Outcome::Ok(value.to_string()),
            Err(reason) => failed(reason),
        }
    }
}

synra_plugin_sdk::export!(Plugin);
