use super::*;
use synra_plugin_sdk::gestures::Contact as Touch;

const POINT: Touch = Touch {
    id: 2,
    x: 0.,
    y: 0.,
};
const DOWN: Contacts = Contacts::One(POINT);

fn packet(id: u64, ms: u64, kind: SampleKind, points: Contacts) -> GestureSample {
    GestureSample {
        first_id: id,
        id,
        time_us: ms * 1000,
        kind,
        points,
    }
}

fn batch(samples: Vec<GestureSample>) -> GestureBatch {
    GestureBatch {
        view_id: 1,
        generation: 1,
        node: SURFACE,
        width: 100.,
        height: 200.,
        scale: 2.,
        samples,
    }
}

#[derive(Default)]
struct Channel(Vec<Value>);

impl Channel {
    fn call(&mut self, message: Value) -> Reply {
        let target = message["target"].clone();
        self.0.push(message);
        Ok(json!({"phase":"active","target":target,"session":"owned-handle"}))
    }

    fn open(&mut self) -> Result<Touchpad, String> {
        let pad = Touchpad::connect("pc".into(), "work".into(), |msg| self.call(msg))?;
        assert_eq!(self.0.last(), Some(&json!({"op":"open","target":"pc"})));
        Ok(pad)
    }
}

fn tap() -> Vec<GestureSample> {
    vec![
        packet(1, 0, SampleKind::Down, DOWN),
        packet(2, 10, SampleKind::FinalPosition, DOWN),
        packet(3, 10, SampleKind::Up, Contacts::Empty),
    ]
}

fn drag() -> Vec<GestureSample> {
    let mut samples = tap();
    samples.push(packet(4, 30, SampleKind::Down, DOWN));
    samples
}

#[test]
fn stationary_hold_and_release_keep_sample_ids_without_idle_status_calls() -> Result<(), String> {
    let mut h = Channel::default();
    let mut pad = h.open()?;
    assert!(!pad.active_capture());
    let hold = pad.consume(batch(drag()), |v| h.call(v))?;
    assert!(pad.active_capture());
    assert_eq!(hold, Some(150_000));
    let frames = batch(vec![
        packet(5, 150, SampleKind::Hold, DOWN),
        packet(6, 151, SampleKind::FinalPosition, DOWN),
        packet(7, 151, SampleKind::Up, Contacts::Empty),
    ]);
    assert_eq!(pad.consume(frames, |v| h.call(v))?, None);
    assert_eq!(h.0.len(), 4);
    for (index, id, kind) in [(1, 3, "leftClick"), (2, 5, "leftDown"), (3, 7, "leftUp")] {
        assert_eq!(
            h.0[index],
            json!({"op":"frame","session":"owned-handle",
            "sampleId":id,"commands":[{"kind":kind}]})
        );
    }
    Ok(())
}

#[test]
fn coalescing_preserves_final_motion_and_click_order() -> Result<(), String> {
    let mut h = Channel::default();
    let mut pad = h.open()?;
    let end = Contacts::One(Touch {
        x: 12.,
        y: -4.,
        ..POINT
    });
    let samples = vec![
        packet(1, 0, SampleKind::Down, DOWN),
        GestureSample {
            first_id: 2,
            ..packet(5, 20, SampleKind::FinalPosition, end)
        },
        packet(6, 20, SampleKind::Up, Contacts::Empty),
        packet(7, 500, SampleKind::Down, DOWN),
        packet(8, 520, SampleKind::FinalPosition, DOWN),
        packet(9, 520, SampleKind::Up, Contacts::Empty),
    ];
    pad.consume(batch(samples), |v| h.call(v))?;
    assert_eq!(h.0.len(), 3);
    assert_eq!(h.0[1]["sampleId"], 5);
    assert_eq!(
        h.0[1]["commands"],
        json!([{"kind":"move","dx":12.,"dy":-4.}])
    );
    assert_eq!(h.0[2]["commands"], json!([{"kind":"leftClick"}]));
    Ok(())
}

#[test]
fn malformed_batches_close_once_and_never_reach_later_samples() -> Result<(), String> {
    for samples in [
        vec![],
        vec![packet(1, 0, SampleKind::Down, DOWN); 9],
        vec![
            packet(1, 12, SampleKind::Down, DOWN),
            packet(2, 11, SampleKind::Move, DOWN),
        ],
        vec![packet(2, 10, SampleKind::Down, DOWN)],
        vec![packet(1, 0, SampleKind::Move, DOWN)],
    ] {
        let mut h = Channel::default();
        let mut pad = h.open()?;
        assert!(pad.consume(batch(samples), |v| h.call(v)).is_err());
        assert!(pad.consume(batch(tap()), |v| h.call(v)).is_err());
        pad.disconnect(|v| h.call(v));
        assert_eq!(h.0.len(), 2);
        assert_eq!(h.0[1], json!({"op":"close","session":"owned-handle"}));
    }
    Ok(())
}

#[test]
fn replacement_capture_cannot_continue_the_previous_drag() -> Result<(), String> {
    let mut h = Channel::default();
    let mut pad = h.open()?;
    let mut samples = drag();
    samples.push(packet(5, 150, SampleKind::Hold, DOWN));
    pad.consume(batch(samples), |v| h.call(v))?;
    assert_eq!(h.0[2]["commands"][0]["kind"], "leftDown");
    let mut changed = batch(vec![packet(6, 170, SampleKind::Move, DOWN)]);
    changed.generation = 2;
    assert!(pad.consume(changed, |v| h.call(v)).is_err());
    assert_eq!(h.0[3]["op"], "close");
    let mut next = h.open()?;
    next.consume(batch(tap()), |v| h.call(v))?;
    assert_eq!(h.0[5]["commands"][0]["kind"], "leftClick");
    Ok(())
}

#[test]
fn host_refusals_and_mismatched_targets_are_terminal() -> Result<(), String> {
    assert!(Touchpad::connect("A".into(), "".into(), |_| Err("denied".into())).is_err());
    assert!(
        Touchpad::connect("A".into(), "".into(), |_| Ok(json!({
            "phase":"active","target":"B","session":"other"
        })))
        .is_err()
    );
    let mut h = Channel::default();
    let mut pad = h.open()?;
    assert!(
        pad.consume(batch(tap()), |_| Err("stopped".into()))
            .is_err()
    );
    assert!(!pad.active_capture());
    Ok(())
}
