//! A foreground page owns one connection. Only accepted native samples can emit frames.
use crate::gestures::{Contact, Point, Recognizer};
use serde_json::{Value, json};
use synra_plugin_sdk::gestures::{Contacts, GestureBatch, GestureSample, SampleKind};

pub(crate) const SURFACE: u32 = 4;

pub(crate) struct Touchpad {
    pub target: String,
    pub name: String,
    session: String,
    recognizer: Recognizer,
    generation: Option<u64>,
    last_id: u64,
    last_us: u64,
    closed: bool,
}

type Reply = Result<Value, String>;

impl Touchpad {
    pub fn connect(
        target: String,
        name: String,
        mut channel: impl FnMut(Value) -> Reply,
    ) -> Result<Self, String> {
        let state = channel(json!({"op":"open", "target":target}))?;
        let session = state["session"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or("missing session")?
            .to_owned();
        if !matches!(
            state["phase"].as_str(),
            Some("pending" | "allowed" | "active")
        ) || state["target"] != target
        {
            let _ = channel(json!({"op":"close","session":session}));
            return Err("unexpected connection state".into());
        }
        Ok(Self {
            target,
            name,
            session,
            recognizer: Recognizer::default(),
            generation: None,
            last_id: 0,
            last_us: 0,
            closed: false,
        })
    }

    pub fn disconnect(&mut self, mut channel: impl FnMut(Value) -> Reply) {
        if !self.closed {
            self.closed = true;
            self.recognizer = Recognizer::default();
            let _ = channel(json!({"op":"close","session":self.session}));
        }
    }

    pub fn active_capture(&self) -> bool {
        !self.closed && self.generation.is_some()
    }

    pub fn consume(
        &mut self,
        batch: GestureBatch,
        mut channel: impl FnMut(Value) -> Reply,
    ) -> Result<Option<u64>, String> {
        if self.closed {
            return Err("closed".into());
        }
        let result = self.process(batch, &mut channel);
        if result.is_err() {
            self.disconnect(channel);
        }
        result
    }

    fn process(
        &mut self,
        batch: GestureBatch,
        channel: &mut impl FnMut(Value) -> Reply,
    ) -> Result<Option<u64>, String> {
        if batch.node != SURFACE
            || batch.generation == 0
            || self.generation.is_some_and(|id| id != batch.generation)
            || !(1..=8).contains(&batch.samples.len())
        {
            return Err("invalid capture".into());
        }
        self.generation = Some(batch.generation);
        for sample in batch.samples {
            if self.last_id.checked_add(1) != Some(sample.first_id)
                || sample.id < sample.first_id
                || sample.time_us < self.last_us
                || (self.last_id == 0 && !matches!(sample.kind, SampleKind::Down))
            {
                return Err("stale sample".into());
            }
            self.last_id = sample.id;
            self.last_us = sample.time_us;
            self.sample(sample, channel)?;
        }
        Ok(self
            .recognizer
            .hold_deadline()
            .and_then(|ms| ms.checked_mul(1000)))
    }

    fn sample(
        &mut self,
        sample: GestureSample,
        channel: &mut impl FnMut(Value) -> Reply,
    ) -> Result<(), String> {
        let contact = |p: synra_plugin_sdk::gestures::Contact| Contact {
            id: p.id,
            position: Point { x: p.x, y: p.y },
        };
        let ms = sample.time_us / 1000;
        let step = match sample.points {
            Contacts::Empty => self.recognizer.update(ms, &[]),
            Contacts::One(p) => self.recognizer.update(ms, &[contact(p)]),
            Contacts::Two((a, b)) => self.recognizer.update(ms, &[contact(a), contact(b)]),
        };
        // A refusal can itself contain a release. Deliver that first, then close.
        if !step.commands.is_empty() {
            let result = channel(json!({
                "op":"frame", "session":self.session, "commands":step.commands, "sampleId":sample.id,
            }))?;
            if result["phase"] != "active" || result["session"] != self.session {
                return Err("input stopped".into());
            }
        }
        if step.refusal.is_some() {
            return Err("gesture refused".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
