<script setup lang="ts">
import type { createTiming } from './timing'
import { UiButton } from '@synra/theme/vue'
import { ref, shallowRef, watch } from 'vue'

const props = defineProps<{ timing: ReturnType<typeof createTiming>, active: boolean }>()
const recording = ref(false)
const report = shallowRef(props.timing.report())

function toggle() {
  if (recording.value)
    report.value = props.timing.report()
  recording.value = !recording.value
  props.timing.reset(recording.value)
  if (recording.value)
    report.value = props.timing.report()
}

watch(() => props.active, (active) => {
  if (!active && recording.value)
    toggle()
})

function range(value: { low: number, high: number }) {
  if (value.low === value.high)
    return value.low.toFixed(1)
  return `${value.low.toFixed(1)}–${value.high.toFixed(1)}`
}
</script>

<template>
  <details v-if="active || report.groups.length" class="touchpad-guide">
    <summary>连接诊断{{ recording ? ' · 测量中' : '' }}</summary>
    <p>从手机采样到电脑执行确认，单位为毫秒。区间反映读取确认时的计时误差。移动和滚动默认统计每包首帧。</p>
    <UiButton v-if="active" variant="default" @click="toggle">
      {{ recording ? '结束并查看结果' : '开始测量' }}
    </UiButton>
    <p v-if="recording">
      请在触摸板上操作，最后一次操作后稍等一秒再结束。
    </p>
    <p v-for="row in report.groups" :key="row.name">
      <strong>{{ row.name }} · {{ row.count }} {{ row.unit }}</strong><br>
      P50 {{ range(row.p50) }} · P95 {{ range(row.p95) }} · P99 {{ range(row.p99) }}
    </p>
    <p v-if="report.missed">
      有 {{ report.missed }} 个回执无法匹配采样，已排除。
    </p>
  </details>
</template>

<style scoped>
details {
  padding-block-end: .75rem;
}
details:not([open]) {
  padding-block-end: 0;
}
p {
  margin-block: .5rem;
  font-size: .875rem;
  line-height: 1.6;
  font-variant-numeric: tabular-nums;
}
</style>
