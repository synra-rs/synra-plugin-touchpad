<script setup lang="ts">
import type { TouchpadHost } from './host'
import { computed, onMounted, onScopeDispose, watch } from 'vue'
import { windowHost } from './host'
import { useSession } from './session'
import { useSurface } from './surface'
import { useComputers } from './targets'

const props = defineProps<{ host?: TouchpadHost }>()
const host = props.host ?? windowHost()
const desktop = host?.env.hostKind() === 'desktop'
const receiverAllowed = host?.env.can('platform:control-pointer') ?? false
const receiverSupported = host?.env.platform() === 'windows'
const targets = useComputers(host)
const session = useSession(host)
const active = computed(() => session.state.value.phase === 'active')
const waiting = computed(() => session.state.value.phase === 'pending')
const surface = useSurface(() => active.value, session.frame, session.cancelGesture)
const selected = targets.selected
const stateLabel = computed(() => active.value ? '已连接' : waiting.value ? '等待电脑允许' : '未连接')

watch(targets.selectedId, () => {
  surface.clear()
  session.disconnect()
})
watch(active, (value) => {
  if (!value)
    surface.clear()
})
onMounted(() => {
  document.documentElement.dataset.theme = host?.env.darkMode() ? 'dark' : 'light'
  if (!desktop)
    void targets.refresh()
})
onScopeDispose(targets.dispose)
</script>

<template>
  <main :class="{ receiver: desktop }">
    <header class="heading">
      <div>
        <p class="eyebrow">
          SYNRA TOUCHPAD
        </p><h1>触摸板</h1>
      </div>
      <span v-if="!desktop" class="status" :class="{ connected: active }" role="status">{{ stateLabel }}</span>
    </header>

    <section v-if="desktop" class="receiver-panel" aria-labelledby="receiver-title">
      <span class="receiver-icon" aria-hidden="true">↖</span>
      <h2 id="receiver-title">
        {{ receiverSupported ? '电脑接收端' : '暂不支持接收控制' }}
      </h2>
      <p v-if="receiverSupported">
        在手机上打开触摸板，选择这台电脑并发起控制。收到请求后，在 Synra 中允许本次控制。
      </p>
      <p v-else>
        当前版本支持控制 Windows 电脑，请在手机上选择一台 Windows 电脑。
      </p>
      <p v-if="receiverSupported && !receiverAllowed" class="notice" role="status">
        请先在此插件的权限中允许鼠标控制。
      </p>
      <p v-if="receiverSupported" class="muted">
        控制期间可在 Synra 主界面随时停止；断连会自动松开鼠标按键。
      </p>
    </section>

    <template v-else>
      <section class="connection" aria-label="连接电脑">
        <div class="target-row">
          <label for="computer">电脑</label>
          <select id="computer" v-model="targets.selectedId.value" :disabled="!host || active || waiting || targets.pending.value">
            <option value="">
              {{ targets.pending.value ? '正在读取…' : '选择电脑' }}
            </option>
            <option v-for="computer in targets.devices.value" :key="computer.deviceId" :value="computer.deviceId" :disabled="!computer.online">
              {{ computer.displayName }}{{ computer.online ? '' : ' · 离线' }}
            </option>
          </select>
          <button type="button" class="quiet" :disabled="!host || active || waiting || targets.pending.value" @click="targets.refresh">
            刷新
          </button>
        </div>
        <div class="connection-row">
          <p v-if="active" role="status">
            正在控制 <strong>{{ selected?.displayName }}</strong>
          </p>
          <p v-else-if="waiting" role="status">
            请在 <strong>{{ selected?.displayName }}</strong> 允许本次控制。
          </p>
          <p v-else class="muted">
            选择已配对的电脑后连接。
          </p>
          <button v-if="active || waiting" type="button" class="quiet" @click="session.disconnect">
            {{ waiting ? '取消' : '断开' }}
          </button>
          <button v-else type="button" :disabled="!host || !selected?.online || session.pending.value" @click="session.connect(selected!.deviceId)">
            连接
          </button>
        </div>
        <p v-if="!host" class="notice" role="status">
          请从 Synra 打开此插件。
        </p>
        <p v-if="targets.error.value || session.error.value" class="notice" role="alert">
          {{ targets.error.value || session.error.value }}
        </p>
        <p v-if="host && !targets.pending.value && !targets.devices.value.length && !targets.error.value" class="muted">
          还没有已配对的电脑，请返回 Synra 设备页配对。
        </p>
        <p v-else-if="!targets.pending.value && targets.devices.value.length && !targets.devices.value.some(computer => computer.online)" class="muted" role="status">
          已配对的电脑都离线。请在电脑上打开 Synra，确认设备在同一网络，再刷新。
        </p>
      </section>

      <div class="touchpad" :class="{ disabled: !active, touching: surface.count.value > 0 }" role="application" aria-label="触摸板区域" aria-describedby="gestures" :aria-disabled="!active" tabindex="0" @pointerdown="surface.start" @pointermove="surface.move" @pointerup="surface.end" @pointercancel="surface.cancelled" @lostpointercapture="surface.cancelled">
        <span class="pad-mark" aria-hidden="true">↖</span>
        <span>{{ active ? '在此滑动' : '连接后即可使用触摸板' }}</span>
      </div>

      <ul id="gestures" class="gestures" aria-label="手势说明">
        <li><span>单指滑动</span>移动指针</li>
        <li><span>单指轻点</span>鼠标左键</li>
        <li><span>双指滑动</span>滚动页面</li>
        <li><span>双指轻点</span>鼠标右键</li>
        <li class="wide">
          <span>双击后按住</span>拖拽，抬手松开
        </li>
      </ul>
    </template>
  </main>
</template>
