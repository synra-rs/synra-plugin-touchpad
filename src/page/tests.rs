use super::*;
use serde_json::json;
use synra_plugin_sdk::{DeviceKind, DevicePlatform, views::ViewControl};

fn peer(n: u32, online: bool) -> DeviceTarget {
    DeviceTarget {
        id: format!("00000000-0000-4000-8000-{n:012}"),
        name: "Office".into(),
        online,
        kind: DeviceKind::Desktop,
        platform: DevicePlatform::Desktop,
    }
}

fn press(request: u64, node: u32, binding: &str) -> Interaction {
    Interaction {
        id: 1,
        node,
        binding: binding.into(),
        request,
        input: ViewInput::Press,
    }
}

fn no_effect(_: Value) -> Result<Value, String> {
    unreachable!("selection must not open a session")
}

#[test]
fn remembered_peer_is_only_a_hint_and_connection_requires_a_second_press() {
    let target = peer(1, true).id;
    let mut page = Page::new(1, true, Some(target.clone()));
    page.update(Ok(vec![peer(1, true)]));
    assert!(page.target().is_none());
    assert!(page.interact(press(1, 21, "connect"), no_effect).is_err());
    assert!(page.interact(press(2, 10, "select"), no_effect).is_ok());
    assert!(page.tree(false).nodes.iter().any(|node| node.id == 120));
    assert!(page.interact(press(2, 21, "connect"), no_effect).is_err());
    let mut calls = Vec::new();
    let mut channel = |msg: Value| {
        calls.push(msg);
        Ok(json!({"session":"handle","target":target,"phase":"pending"}))
    };
    assert!(page.interact(press(3, 21, "connect"), &mut channel).is_ok());
    let tree = page.tree(false);
    assert!(!tree.nodes.iter().any(|node| node.id == 120));
    assert!(
        tree.nodes
            .iter()
            .any(|n| matches!(&n.control, ViewControl::GestureSurface(g)
        if n.id==SURFACE && g.limit==2 && g.target==target.as_bytes()))
    );
    assert!(page.interact(press(4, 21, "connect"), no_effect).is_err());
    assert!(page.interact(press(5, 22, "stop"), channel).is_ok());
    assert_eq!(
        calls,
        vec![
            json!({"op":"open","target":target}),
            json!({"op":"close","session":"handle"})
        ]
    );
    assert!(page.pad.is_none() && page.target().is_none());
}

#[test]
fn reordering_or_removing_a_device_cannot_switch_the_target() {
    let mut page = Page::new(1, true, None);
    page.update(Ok(vec![peer(1, true), peer(2, true)]));
    assert!(page.interact(press(1, 10, "select"), no_effect).is_ok());
    page.update(Err(RosterError::Unavailable));
    assert!(page.target().is_none());
    assert!(page.tree(false).nodes.iter().any(|node| node.id == 29));
    page.update(Ok(vec![peer(2, true), peer(1, true)]));
    assert_eq!(page.target().map(|p| &p.id), Some(&peer(1, true).id));
    page.update(Ok(vec![peer(1, false), peer(2, true)]));
    assert!(page.target().is_none());
    assert!(page.interact(press(2, 21, "connect"), no_effect).is_err());
    assert!(page.interact(press(3, 10, "select"), no_effect).is_err());
}

#[test]
fn only_controllers_select_targets_regardless_of_form_factor() {
    let mut page = Page::new(1, false, None);
    assert!(page.interact(press(1, 10, "select"), no_effect).is_err());
    assert!(
        page.tree(true)
            .nodes
            .iter()
            .all(|n| !matches!(n.control, ViewControl::Button(_)))
    );
    let mut page = Page::new(1, true, None);
    let mut phone = peer(99, true);
    phone.kind = DeviceKind::Mobile;
    let mut devices = vec![phone];
    devices.extend((1..=7).map(|n| peer(n, true)));
    page.update(Ok(devices));
    assert_eq!(page.devices.visible()[0].kind, DeviceKind::Mobile);
    assert!(page.interact(press(1, 17, "next"), no_effect).is_ok());
    assert!(page.interact(press(2, 10, "select"), no_effect).is_ok());
    assert_eq!(page.target().map(|d| &d.id), Some(&peer(6, true).id));
}
