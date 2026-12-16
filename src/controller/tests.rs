use super::Touchpad;
use serde_json::{Value, json};

#[derive(Default)]
struct Channel {
    calls: Vec<Value>,
}

impl Channel {
    fn call(&mut self, value: Value) -> Result<Value, String> {
        self.calls.push(value);
        Ok(json!({"phase":"active","session":"owned-handle"}))
    }

    fn run(&mut self, plugin: &mut Touchpad, args: Value) -> Result<Value, String> {
        plugin.invoke(&args.to_string(), |value| self.call(value))
    }

    fn frame(&mut self, plugin: &mut Touchpad, now: u64, contacts: Value) -> Result<Value, String> {
        self.run(
            plugin,
            json!({"op":"frame","nowMs":now,"contacts":contacts}),
        )
    }
}

#[test]
fn timing_ids_reach_the_host_only_when_a_sample_emits_commands() -> Result<(), String> {
    let mut plugin = Touchpad::default();
    let mut host = Channel::default();
    host.run(&mut plugin, json!({"op":"connect","target":"computer-id"}))?;
    for (id, contacts) in [(41, json!([{"id":2,"x":0,"y":0}])), (42, json!([]))] {
        host.run(
            &mut plugin,
            json!({"op":"frame","nowMs":id,"sampleId":id,"contacts":contacts}),
        )?;
    }
    assert_eq!(
        host.calls[1],
        json!({"op":"status","session":"owned-handle"})
    );
    assert_eq!(host.calls[2]["sampleId"], 42);
    assert_eq!(host.calls[2]["commands"], json!([{"kind":"leftClick"}]));
    Ok(())
}

#[test]
fn ui_contacts_become_ordered_headless_commands() -> Result<(), String> {
    let mut plugin = Touchpad::default();
    let mut host = Channel::default();
    host.run(&mut plugin, json!({"op":"connect","target":"computer-id"}))?;
    host.frame(&mut plugin, 0, json!([{"id":1,"x":0,"y":0}]))?;
    host.frame(&mut plugin, 20, json!([{"id":1,"x":12,"y":-4}]))?;
    host.frame(&mut plugin, 30, json!([]))?;
    host.frame(&mut plugin, 500, json!([{"id":2,"x":0,"y":0}]))?;
    host.frame(&mut plugin, 520, json!([]))?;
    let frames: Vec<_> = host
        .calls
        .iter()
        .filter(|call| call["op"] == "frame")
        .collect();
    assert_eq!(
        frames,
        vec![
            &json!({"op":"frame","session":"owned-handle","commands":[{"kind":"move","dx":12.0,"dy":-4.0}]}),
            &json!({"op":"frame","session":"owned-handle","commands":[{"kind":"leftClick"}]})
        ]
    );
    Ok(())
}

#[test]
fn pointer_cancel_releases_a_drag_before_reporting_status() -> Result<(), String> {
    let mut plugin = Touchpad::default();
    let mut host = Channel::default();
    host.run(&mut plugin, json!({"op":"connect","target":"computer-id"}))?;
    host.frame(&mut plugin, 0, json!([{"id":1,"x":0,"y":0}]))?;
    host.frame(&mut plugin, 20, json!([]))?;
    let second = host.frame(&mut plugin, 80, json!([{"id":2,"x":0,"y":0}]))?;
    assert_eq!(second["holdUntilMs"], 200);
    let held = host.frame(&mut plugin, 200, json!([{"id":2,"x":0,"y":0}]))?;
    assert!(held.get("holdUntilMs").is_none());
    host.run(&mut plugin, json!({"op":"cancel"}))?;
    let commands: Vec<_> = host
        .calls
        .iter()
        .filter_map(|call| call.get("commands"))
        .collect();
    assert_eq!(
        commands,
        vec![
            &json!([{"kind":"leftClick"}]),
            &json!([{"kind":"leftDown"}]),
            &json!([{"kind":"leftUp"}])
        ]
    );
    Ok(())
}

#[test]
fn reconnect_closes_old_handle_and_resets_gestures() -> Result<(), String> {
    let mut plugin = Touchpad::default();
    let mut host = Channel::default();
    host.run(&mut plugin, json!({"op":"connect","target":"first"}))?;
    host.frame(&mut plugin, 100, json!([{"id":1,"x":0,"y":0}]))?;
    host.run(&mut plugin, json!({"op":"connect","target":"second"}))?;
    host.frame(&mut plugin, 0, json!([]))?;
    let management: Vec<_> = host
        .calls
        .iter()
        .filter(|call| call["op"] != "status")
        .collect();
    assert_eq!(
        management,
        vec![
            &json!({"op":"open","target":"first"}),
            &json!({"op":"close","session":"owned-handle"}),
            &json!({"op":"open","target":"second"}),
        ]
    );
    Ok(())
}

#[test]
fn malformed_input_closes_the_owned_session_and_host_errors_are_not_success() -> Result<(), String>
{
    let mut plugin = Touchpad::default();
    let mut host = Channel::default();
    host.run(&mut plugin, json!({"op":"connect","target":"first"}))?;
    assert!(plugin.invoke("{", |value| host.call(value)).is_err());
    assert_eq!(
        host.calls.last(),
        Some(&json!({"op":"close","session":"owned-handle"}))
    );
    assert_eq!(
        host.run(&mut plugin, json!({"op":"status"}))?,
        json!({"phase":"idle"})
    );
    let refused = plugin.invoke(r#"{"op":"connect","target":"second"}"#, |_| {
        Err("permission denied".to_owned())
    });
    assert_eq!(refused, Err("permission denied".to_owned()));
    Ok(())
}
