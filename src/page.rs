//! A page remembers candidates, never authority. The second press opens the connection.
use crate::controller::{SURFACE, Touchpad};
use serde_json::Value;
use synra_plugin_sdk::{
    DeviceKind, DeviceTarget,
    views::{Interaction, ViewEffect, ViewError, ViewInput, ViewNode as Node, ViewTree},
};

const PAGE_SIZE: usize = 6;

pub(crate) struct Page {
    pub id: u64,
    pub mobile: bool,
    pub pad: Option<Touchpad>,
    pub remembered: Option<String>,
    selected: Option<String>,
    devices: Vec<DeviceTarget>,
    offset: usize,
    request: u64,
    notice: Option<&'static str>,
}

impl Page {
    pub fn new(id: u64, mobile: bool, remembered: Option<String>) -> Self {
        Self {
            id,
            mobile,
            remembered,
            pad: None,
            selected: None,
            devices: vec![],
            offset: 0,
            request: 0,
            notice: None,
        }
    }

    pub fn update(&mut self, devices: Option<Vec<DeviceTarget>>) {
        if devices.is_none() {
            self.notice = Some("请先允许插件查看已配对的设备");
        }
        self.devices = devices
            .unwrap_or_default()
            .into_iter()
            .filter(|d| matches!(d.kind, DeviceKind::Desktop))
            .collect();
        if self.offset >= self.devices.len() {
            self.offset = 0;
        }
        if self.selected.is_some() && self.target().is_none() {
            self.selected = None;
            self.notice = Some("所选电脑已离线或移除，请重新选择");
        }
    }

    fn target(&self) -> Option<&DeviceTarget> {
        self.devices
            .iter()
            .find(|d| d.online && self.selected.as_ref() == Some(&d.id))
    }

    pub fn interact(
        &mut self,
        event: Interaction,
        channel: impl FnMut(Value) -> Result<Value, String>,
    ) -> Result<ViewEffect, ViewError> {
        if event.id != self.id || event.request <= self.request || !self.mobile {
            return Err(ViewError::Stale);
        }
        self.request = event.request;
        if !matches!(event.input, ViewInput::Press) {
            return Err(ViewError::Rejected);
        }
        self.notice = None;
        let picking = self.selected.is_none() && self.pad.is_none();
        match (event.node, event.binding.as_str()) {
            (10..=15, "select") if picking => {
                let device = self
                    .devices
                    .get(self.offset + (event.node - 10) as usize)
                    .filter(|d| d.online)
                    .ok_or(ViewError::Stale)?;
                self.selected = Some(device.id.clone());
            }
            (16, "prev") if picking && self.offset >= PAGE_SIZE => self.offset -= PAGE_SIZE,
            (17, "next") if picking && self.offset + PAGE_SIZE < self.devices.len() => {
                self.offset += PAGE_SIZE
            }
            (20, "back") if self.pad.is_none() && !picking => self.selected = None,
            (21, "connect") if self.pad.is_none() => {
                let d = self.target().ok_or(ViewError::Stale)?;
                match Touchpad::connect(d.id.clone(), label(d), channel) {
                    Ok(pad) => self.pad = Some(pad),
                    Err(_) => self.notice = Some("无法请求控制，请检查输入和设备发送权限"),
                }
            }
            (22, "stop") => {
                self.pad.take().ok_or(ViewError::Stale)?.disconnect(channel);
                self.selected = None;
            }
            _ => return Err(ViewError::Rejected),
        }
        Ok(ViewEffect::Refresh)
    }

    pub fn tree(&self, can_receive: bool) -> ViewTree {
        let mut nodes = Vec::new();
        if let Some(notice) = self.notice {
            nodes.push(Node::status(2, notice));
        }
        if !self.mobile {
            nodes.push(Node::text(
                3,
                if can_receive {
                    "从手机选择本机。每次控制都需要在电脑上确认，按 Esc 可以停止。"
                } else {
                    "本机尚未开放指针接收，请检查系统支持和插件的指针权限。"
                },
            ));
        } else if let Some(pad) = &self.pad {
            nodes.push(Node::status(3, format!("目标 · {}", pad.name)));
            nodes.push(Node::button(22, "停止并返回", "stop", true));
            nodes.push(Node::gesture_surface(SURFACE, pad.target.clone(), 2));
            nodes.push(Node::text(
                5,
                "单指移动或轻点，双指滚动或右击。双击后按住可拖拽。",
            ));
        } else if let Some(d) = self.target() {
            nodes.push(Node::text(
                3,
                format!("请求控制 {}？请在电脑上核对本次请求。", label(d)),
            ));
            nodes.push(Node::button(21, "请求控制", "connect", true));
            nodes.push(Node::button(20, "更换电脑", "back", true));
        } else {
            self.picker(&mut nodes);
        }
        let root: Vec<_> = nodes.iter().map(|n| n.id).collect();
        nodes.push(Node::column(1, root));
        ViewTree { root: 1, nodes }
    }

    fn picker(&self, nodes: &mut Vec<Node>) {
        nodes.push(Node::text(
            3,
            if self.devices.is_empty() {
                "没有已配对的电脑"
            } else {
                "选择要控制的电脑"
            },
        ));
        for (i, d) in self
            .devices
            .iter()
            .skip(self.offset)
            .take(PAGE_SIZE)
            .enumerate()
        {
            let state = if !d.online {
                "离线"
            } else if self.remembered.as_ref() == Some(&d.id) {
                "上次使用"
            } else {
                "在线"
            };
            nodes.push(Node::button(
                10 + i as u32,
                format!("{} · {state}", label(d)),
                "select",
                d.online,
            ));
        }
        if self.offset >= PAGE_SIZE {
            nodes.push(Node::button(16, "上一页", "prev", true));
        }
        if self.offset + PAGE_SIZE < self.devices.len() {
            nodes.push(Node::button(17, "下一页", "next", true));
        }
    }
}

fn label(device: &DeviceTarget) -> String {
    let name: String = device.name.chars().filter(|c| {
        !c.is_control() && !matches!(c, '\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
    }).take(16).collect();
    format!(
        "{} · {}",
        name.trim(),
        device.id.get(28..).unwrap_or_default()
    )
}

#[cfg(test)]
mod tests;
