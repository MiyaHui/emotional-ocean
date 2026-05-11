# 情绪海 (Emotional Ocean) -- 视觉设计审查报告

审查日期: 2026-05-08
审查范围: 全部 shader 文件、渲染层、伴侣系统、主循环合成

---

## 总体评分: 6.5/10

系统架构扎实，流体模拟技术上正确，伴侣行为系统设计精良。但存在一个**致命问题**（伴侣 SDF 从未被渲染到屏幕）和多处视觉品质不足的问题，距离"世界级儿童情感体验"仍有显著差距。

---

## 一、致命问题 (P0) -- 必须立即修复

### 1.1 伴侣 SDF 从未被渲染

`main.ts` 第 359-364 行：

```typescript
private renderCompanion(uniforms: ReturnType<CompanionRenderer['getUniforms']>): void {
    // The companion_sdf.frag shader is used via the companion renderer's uniforms
    // For now, the companion is rendered as glow particles managed by CompanionRenderer
    // The SDF rendering would use the fullscreen quad with companion_sdf.frag
    // This is handled by the companion_sdf shader with the control points
  }
```

**这是空函数！** `companion_sdf.frag` 中精心编写的 metaball SDF、mood color、internal glow 全部未被使用。屏幕上永远看不到伴侣的核心形体，只能看到 24 个微小的 glow particles（如果它们被渲染的话）。

**修复方案**: 需要实现完整的伴侣渲染管线。

### 1.2 Substance 渲染未连接

`SubstanceRenderer` 被实例化和 update，但其输出从未被渲染到屏幕。`substance.frag` 中定义的四种情感物质（fragmented/soft/dense/turbid）在视觉上完全不可见。孩子触摸屏幕后，只能看到流体 dye 的颜色变化，看不到设计文档中描述的"情感物质"形态。

### 1.3 ParticleLayer.render() 使用默认值

`main.ts` 第 348 行调用 `this.particles.render()`，这会使用硬编码的默认值：

```typescript
render(): void {
    this.renderWithState({
      time: performance.now() / 1000,
      dt: 0,
      companionPos: [0.5, 0.5],  // 永远在屏幕中央
      companionInfluence: 0,      // 永远为零
      breathPhase: 0,
    });
  }
```

粒子系统完全忽略了伴侣位置和呼吸状态，等于一个静态装饰层。

---

## 二、逐模块详细审查

---

### 2.1 deep_ocean.frag -- 深海背景

**评分**: 视觉品质 5/10 | 情感表达 4/10 | 儿童适宜性 6/10

**优点**:
- 三层 simplex noise 叠加（n1*0.5 + n2*0.3 + n3*0.2）创造了合理的深度感
- turbidity/stability 双参数控制色彩在清澈深蓝与浑浊暗褐之间过渡
- 垂直深度渐变（底部更暗）符合深海直觉

**问题**:

**问题 1: 色彩太暗，对儿童过于压抑**

```glsl
vec3 deepDark   = vec3(0.01, 0.02, 0.06);   // 接近纯黑
vec3 deepBright = vec3(0.05, 0.15, 0.30);    // 非常暗的蓝
```

即使是最高 stability，背景也只有 (0.05, 0.15, 0.30) 的亮度。在手机屏幕上，这几乎是不可见的黑色。儿童产品需要更温暖、更有光感的深海。

**修复**:

```glsl
// 温暖的深海：保留深度感但加入暖光
vec3 deepDark   = vec3(0.02, 0.04, 0.10);    // 深蓝带微紫
vec3 deepBright = vec3(0.08, 0.20, 0.38);    // 清澈深蓝，更亮
// 加入生物发光的暖色层次
vec3 warmGlow   = vec3(0.15, 0.10, 0.05);    // 微弱暖金
float glowMask = snoise(vec3(uv * 1.5, u_time * 0.05)) * 0.5 + 0.5;
finalColor += warmGlow * glowMask * 0.1 * u_stability;
```

**问题 2: 呼吸脉冲几乎不可见**

```glsl
float breathPulse = breath * 0.03 * u_stability;
finalColor += breathPulse;
```

0.03 的亮度变化在 sRGB 显示器上肉眼几乎无法感知。整个海洋应该是"活的"，像一个巨大生物在呼吸。

**修复**:

```glsl
// 呼吸应该影响整体亮度和色温，而不仅仅是加法偏移
float breathPulse = breath * 0.08 * u_stability;
finalColor *= (1.0 + breathPulse);
// 呼吸时色温微暖
vec3 breathWarm = vec3(0.02, 0.01, -0.01) * breath * u_stability;
finalColor += breathWarm;
```

**问题 3: 缺少深海光效**

没有 caustics（水下光斑）、god rays（神光）或 bioluminescence（生物发光）。这些是深海视觉的核心元素。

**修复** -- 添加简化 caustics:

```glsl
// Caustics: 双层 noise 的干涉图案
float caustic1 = snoise(vec3(uv * 8.0, u_time * 0.3));
float caustic2 = snoise(vec3(uv * 8.0 + vec3(5.0), u_time * 0.25));
float caustics = pow(max(0.0, sin(caustic1 * 3.14159 + caustic2)), 3.0);
// 只在屏幕上方区域显示（光线从上方来）
caustics *= smoothstep(0.3, 0.9, uv.y) * 0.15 * u_stability;
finalColor += vec3(0.1, 0.15, 0.2) * caustics;
```

---

### 2.2 companion_sdf.frag -- 伴侣 SDF 形体

**评分**: 视觉品质 7/10 | 情感表达 6/10 | 儿童适宜性 7/10

**优点**:
- Metaball 场方法正确，能产生有机的 blob 形状
- 三层 noise 扰动（3.0, 6.0, 12.0 频率）有效防止对称性
- mood color 在蓝紫（negative）和暖金（positive）之间过渡的设计理念正确
- premultiplied alpha 的半透明处理成熟

**问题**:

**问题 1: 三个 120 度对称 metaball 有面部风险**

```glsl
float blobAngle1 = u_time * 0.2;
float blobAngle2 = u_time * 0.15 + 2.094; // 120 degrees
float blobAngle3 = u_time * 0.18 + 4.189; // 240 degrees
```

三个 blob 以 120 度均匀分布旋转。当它们转到特定角度时，两个在上方、一个在下方，恰好构成"两只眼睛+一张嘴"的三角形。这是**面部模式风险**。

**修复**: 打破三等分对称性。

```glsl
// 使用非对称角度分布和不同轨道参数
float blobAngle1 = u_time * 0.17;
float blobAngle2 = u_time * 0.13 + 1.8;   // 非 120 度
float blobAngle3 = u_time * 0.21 + 3.9;   // 非 240 度

// 不同的轨道半径和 blob 大小
field += metaballField(uv, vec2(cos(blobAngle1), sin(blobAngle1)) * radius * 0.5, radius * 0.6);
field += metaballField(uv, vec2(cos(blobAngle2), sin(blobAngle2)) * radius * 0.35, radius * 0.7);  // 更大但更近
field += metaballField(uv, vec2(cos(blobAngle3), sin(blobAngle3)) * radius * 0.55, radius * 0.45);
```

**问题 2: 内部 glow 基于距中心距离，过于对称**

```glsl
float distFromCenter = length(uv);
float internalGlow = exp(-distFromCenter * distFromCenter * 15.0) * u_luminosity;
```

这产生了一个完美的圆形 glow，看起来像灯泡而不是生命体。

**修复**: 用 noise 扰动 glow 的形状。

```glsl
// 用 noise 打破 glow 的圆形对称
float glowNoise = snoise(vec3(uv * 4.0, u_time * 0.1)) * 0.3;
float distortedDist = length(uv) + glowNoise;
float internalGlow = exp(-distortedDist * distortedDist * 12.0) * u_luminosity;

// 添加脉动效果 -- glow 应该像心跳一样起伏
float pulse = sin(u_time * 1.5) * 0.5 + 0.5;
internalGlow *= (0.7 + 0.3 * pulse);
```

**问题 3: mood color 缺乏中间色调和渐变**

当 mood 为 0（中性）时，颜色是 `vec3(0.6, 0.7, 1.0)` -- 冷蓝色。对于一个"中性"状态的伴侣，应该是更温暖、更有生命感的颜色。

**修复**:

```glsl
// 中性状态应该是温暖的乳白色，而非冷蓝
vec3 neutralColor = vec3(0.8, 0.75, 0.7);  // 温暖乳白
if (u_mood < 0.0) {
    float t = -u_mood;
    moodColor = mix(neutralColor, vec3(0.4, 0.25, 0.7), t);  // 深紫
} else {
    float t = u_mood;
    moodColor = mix(neutralColor, vec3(1.0, 0.85, 0.5), t);  // 暖金
}
```

**问题 4: edge 没有柔和的外部 glow**

伴侣的边缘是硬切断的（`if (shape < 0.001) discard`）。一个生命体应该有柔和的外发光，像水母或深海生物。

**修复**:

```glsl
// 在 discard 之前添加外部 glow
float outerGlow = smoothstep(-0.15, -edgeWidth, sdf) * u_luminosity * 0.3;
vec3 glowColor = moodColor * outerGlow;
float glowAlpha = outerGlow * 0.4;

// 如果在外部 glow 区域内，不要 discard
if (shape < 0.001 && outerGlow < 0.001) discard;

// 最终合成
if (shape >= 0.001) {
    // 核心形体
    fragColor = vec4(color * alpha, alpha);
} else {
    // 外部 glow
    fragColor = vec4(glowColor * glowAlpha, glowAlpha);
}
```

---

### 2.3 substance.frag -- 情感物质

**评分**: 视觉品质 5/10 | 情感表达 4/10 | 儿童适宜性 6/10

**问题**:

**问题 1: 色彩缺乏情感关联**

```glsl
tint = vec3(0.8, 0.3, 0.3); // red-ish for fragmented
tint = vec3(0.4, 0.6, 0.9); // blue for soft
tint = vec3(0.3, 0.8, 0.4); // green for dense
tint = vec3(0.7, 0.5, 0.3); // brown for turbid
```

这些是"程序员颜色"，不是"设计师颜色"。情感物质应该有更丰富的色调层次和内在发光。

**修复**:

```glsl
// Fragmented (碎裂/愤怒): 暗红到橙红的脉动
tint = vec3(0.9, 0.25, 0.15) + vec3(0.1, 0.05, 0.0) * sin(u_time * 3.0);

// Soft (柔软/平静): 半透明的蓝绿，像水母
tint = vec3(0.3, 0.65, 0.85) + vec3(0.05, 0.1, 0.05) * sin(u_time * 0.8);

// Dense (浓密/专注): 深紫到金色的渐变
tint = mix(vec3(0.45, 0.2, 0.6), vec3(0.8, 0.65, 0.3), sin(u_time * 0.5) * 0.5 + 0.5);

// Turbid (浑浊/焦虑): 不稳定的黄绿色
tint = vec3(0.6, 0.55, 0.2) + vec3(0.1, -0.05, 0.1) * sin(u_time * 1.5);
```

**问题 2: 缺少物质间的视觉交互**

当两种物质在空间上重叠时，没有视觉上的混合或反应。添加简单的 additive blending 或色域变化会让物质感觉更"活"。

---

### 2.4 particle.vert / particle.frag -- 环境粒子

**评分**: 视觉品质 5/10 | 情感表达 3/10 | 儿童适宜性 7/10

**问题**:

**问题 1: 所有粒子颜色几乎相同**

```glsl
vec3 baseColor = vec3(0.4, 0.6, 0.9); // soft blue-white
vec3 colorShift = vec3(
    sin(v_random * 6.2831) * 0.1,    // +/- 0.1
    cos(v_random * 6.2831) * 0.1,
    sin(v_random * 12.566) * 0.05
);
```

750 个粒子的色彩变化范围仅为 +/- 0.1，视觉上几乎全是同一种蓝色。

**修复**: 让粒子色彩随情绪状态变化。

```glsl
// 传递情绪状态到粒子
uniform float u_mood;      // -1 to 1
uniform float u_activation; // 0 to 1

// 根据情绪改变基础色
vec3 calmColor  = vec3(0.4, 0.65, 0.9);   // 平静蓝
vec3 warmColor  = vec3(0.9, 0.7, 0.4);    // 温暖金
vec3 agitatColor = vec3(0.8, 0.3, 0.35);  // 激动红

vec3 baseColor;
if (u_mood > 0.0) {
    baseColor = mix(calmColor, warmColor, u_mood);
} else {
    baseColor = mix(calmColor, agitatColor, -u_mood * 0.5);
}

// 更大的色彩偏移范围
vec3 colorShift = vec3(
    sin(v_random * 6.2831) * 0.15,
    cos(v_random * 6.2831) * 0.15,
    sin(v_random * 12.566) * 0.1
);
```

**问题 2: 粒子尺寸太小**

```glsl
gl_PointSize = v_size * min(u_resolution.x, u_resolution.y) * 0.003;
```

在 1080p 屏幕上，`min(1920, 1080) * 0.003 = 3.24` 像素。加上 `v_size` 范围 0.5-1.5，实际点大小为 1.6-4.9 像素。这太小了，在手机上几乎看不到。

**修复**:

```glsl
gl_PointSize = v_size * min(u_resolution.x, u_resolution.y) * 0.006;  // 翻倍
// 设置合理的上下限
gl_PointSize = clamp(gl_PointSize, 2.0, 20.0);
```

**问题 3: 粒子呼吸位移太微弱**

```glsl
float breathX = sin(u_time * 0.3 + a_random * 6.2831) * 0.003;
float breathY = cos(u_time * 0.25 + a_random * 6.2831) * 0.004;
```

0.003-0.004 的归一化坐标位移在屏幕上约 3-4 像素，几乎无法感知。

**修复**:

```glsl
float breathX = sin(u_time * 0.3 + a_random * 6.2831) * 0.008;
float breathY = cos(u_time * 0.25 + a_random * 6.2831) * 0.010;
// 添加二级呼吸波，模拟潮汐
float tideX = sin(u_time * 0.08) * 0.005;
float tideY = cos(u_time * 0.06) * 0.004;
```

---

### 2.5 Fluid Simulation (fluid_*.frag)

**评分**: 视觉品质 7/10 | 情感表达 5/10 | 儿童适宜性 7/10

**优点**:
- 完整的 Navier-Stokes solver：advection -> divergence -> pressure solve -> gradient subtract -> vorticity
- 256x256 速度场 + 512x512 dye 场，性能与质量平衡合理
- Vorticity confinement 正确实现，能产生好看的旋涡
- 20 次 Jacobi 迭代的压力求解足够稳定

**问题**:

**问题 1: advection 中的速度单位不一致**

```glsl
vec2 prevUV = uv - vel * u_dt * u_texelSize;
```

`vel` 存储在纹理中，单位不确定。`u_texelSize` 是 `1/256`。如果 `vel` 的单位是"每秒 texel 数"，那 `vel * u_dt * u_texelSize` 就是对的。但如果 `vel` 是"每秒 UV 数"，那 `u_texelSize` 就多余了。需要确认单位一致性。

**问题 2: 缺少边界条件**

流体在屏幕边缘没有反射或衰减，只是简单 wrap。这会导致触摸屏幕边缘时出现不自然的流体行为。

**修复**: 在 advection shader 中添加边缘衰减。

```glsl
// 边缘衰减：靠近边缘时速度衰减
float edgeFade = smoothstep(0.0, 0.05, uv.x) * smoothstep(0.0, 0.05, uv.y)
               * smoothstep(0.0, 0.05, 1.0 - uv.x) * smoothstep(0.0, 0.05, 1.0 - uv.y);
vel *= edgeFade;
```

**问题 3: Splat 着色器过于简单**

```glsl
float splat = exp(-dot(diff, diff) / u_radius);
```

这是一个简单的高斯 splat。对于"触摸液体"的体验，splat 应该有更有机的形状，带有 noise 扰动。

**修复**:

```glsl
// 添加 noise 扰动让 splat 更有机
float noiseVal = snoise(vec3(diff * 10.0, u_time * 0.5)) * 0.3;
float distortedDist = dot(diff, diff) + noiseVal * u_radius * 0.5;
float splat = exp(-distortedDist / u_radius);
```

---

### 2.6 residue.frag -- 情感残渣层

**评分**: 视觉品质 4/10 | 情感表达 3/10 | 儿童适宜性 6/10

**问题**:

**问题 1: 残渣只是简单的线性衰减叠加**

```glsl
vec4 decayed = existing * u_decay;
vec4 result = decayed + substance * u_substanceAlpha;
```

这太简单了。情感残渣应该是有质感的 -- 应该有轻微的空间扩散、色彩漂移、和"沉积"感。

**修复**:

```glsl
// 添加空间扩散：采样邻居并轻微混合
vec4 n1 = texture(u_accumBuffer, uv + vec2(u_texelSize.x * 2.0, 0.0));
vec4 n2 = texture(u_accumBuffer, uv - vec2(u_texelSize.x * 2.0, 0.0));
vec4 n3 = texture(u_accumBuffer, uv + vec2(0.0, u_texelSize.y * 2.0));
vec4 n4 = texture(u_accumBuffer, uv - vec2(0.0, u_texelSize.y * 2.0));
vec4 diffused = (n1 + n2 + n3 + n4) * 0.25;
vec4 blurred = mix(existing, diffused, 0.05); // 轻微模糊

vec4 decayed = blurred * u_decay;

// 色彩漂移：残渣颜色随时间缓慢变化
float hueShift = sin(u_time * 0.1) * 0.02;
decayed.r += hueShift;
decayed.b -= hueShift;
```

**问题 2: 分辨率固定 512x512**

在高 DPI 屏幕上会明显像素化。应该至少使用屏幕分辨率的一半。

---

### 2.7 CompanionRenderer.ts -- 伴侣渲染器

**评分**: 视觉品质 6/10 | 情感表达 6/10 | 儿童适宜性 7/10

**优点**:
- 10 个独立噪声通道的控制点设计，每个点有自己的噪声种子和采样速率
- 整体湍流（turbulence）层叠在个体噪声之上
- Glow particles 有生命周期、轨道运动、和情绪响应（distress 时靠近）

**问题**:

**问题 1: 控制点均匀分布在圆上**

```typescript
this.pointAngles[i] = (i / numControlPoints) * Math.PI * 2;
```

10 个点等距分布。虽然有噪声扰动，但基础构型的对称性可能在扰动较弱时暴露出来。

**修复**: 使用非均匀分布。

```typescript
// 黄金角分布 -- 天然的非对称性
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
for (let i = 0; i < numControlPoints; i++) {
    this.pointAngles[i] = i * GOLDEN_ANGLE;
    this.pointSeeds[i] = 100 + i * 37;
}
```

**问题 2: 噪声扰动幅度可能不足**

```typescript
const POINT_NOISE_AMP = 0.012;
```

0.012 归一化坐标约等于伴侣半径的 10%（BASE_BLOB_RADIUS = 0.06）。这可能不足以打破对称性，特别是在低 activation（安静）状态下。

**修复**:

```typescript
// 扰动幅度应随状态变化：安静时扰动更大（防止面部模式）
const POINT_NOISE_AMP_BASE = 0.015;
// 在 updateControlPoints 中：
const antiSymmetryBoost = state.stability > 0.7 ? 1.5 : 1.0; // 非常安静时加大扰动
const effectiveNoiseAmp = POINT_NOISE_AMP_BASE * antiSymmetryBoost;
```

**问题 3: Glow particles 数量太少**

24 个 glow particles 对于一个需要"被情感物质环绕"的伴侣来说太少了。特别是 calm 状态下应该有更多、更柔和的光点。

**修复**: 增加到 48-64 个粒子，并根据情绪状态动态调整。

---

### 2.8 CompanionSystem.ts -- 伴侣状态系统

**评分**: 视觉品质 N/A | 情感表达 7/10 | 儿童适宜性 8/10

**优点**:
- 六维连续状态空间（volume, stability, luminosity, affinity, breathingDepth, neediness）
- 每个参数独立的插值速度和噪声漂移
- Exponential decay 插值确保平滑过渡
- Neediness 系统在长时间无互动时让伴侣"渴望"互动

**问题**:

**问题 1: 漂移幅度可能太小**

```typescript
const DRIFT_AMPLITUDES: Record<keyof CompanionState, number> = {
  volume: 0.015,
  stability: 0.01,
  luminosity: 0.012,
  affinity: 0.02,
  breathingDepth: 0.008,
  neediness: 0.005,
};
```

这些漂移量在每帧应用时会被 `noise3D(t * 0.05, seed, 0) * amp` 调制。由于 `noise3D` 返回约 [-1, 1]，实际漂移为 +/- 0.015（volume）。这相当于 volume 的 1.5% 变化，可能不够"活"。

**修复**:

```typescript
const DRIFT_AMPLITUDES: Record<keyof CompanionState, number> = {
  volume: 0.025,        // 增大
  stability: 0.015,
  luminosity: 0.02,
  affinity: 0.03,
  breathingDepth: 0.012,
  neediness: 0.008,
};
```

**问题 2: 位置 jitter 使用 Math.random()**

```typescript
const jitterX = (Math.random() - 0.5) * 2 * jitterScale;
const jitterY = (Math.random() - 0.5) * 2 * jitterScale;
```

`Math.random()` 每帧产生完全独立的随机数，会导致高频抖动。应该使用噪声。

**修复**:

```typescript
const jitterX = noise3D(this.noiseTime * 2.0, 700, 0) * jitterScale;
const jitterY = noise3D(this.noiseTime * 2.0, 800, 0) * jitterScale;
```

---

### 2.9 BreathingSystem.ts -- 呼吸系统

**评分**: 视觉品质 N/A | 情感表达 7/10 | 儿童适宜性 8/10

**优点**:
- 非对称吸气/呼气周期（吸气 1.0-1.5s，呼气 1.5-2.5s）
- 每周期 +/-15% 幅度和 +/-10% 频率变化
- Perlin noise 调制防止纯正弦波
- 情绪调节：高 activation -> 快而浅，低 activation -> 慢而深

**问题**:

**问题 1: 吸气和呼气曲线过于对称**

```typescript
function inhaleCurve(t: number): number {
  return Math.sin(t * Math.PI * 0.5);
}
function exhaleCurve(t: number): number {
  return Math.cos(t * Math.PI * 0.5);
}
```

`sin(t * PI/2)` 和 `cos(t * PI/2)` 在数学上是完全对称的镜像。真实呼吸中，吸气通常是较平滑的上升，呼气开始较快然后逐渐减缓。

**修复**:

```typescript
function inhaleCurve(t: number): number {
  // 吸气：缓慢开始，加速到顶点
  return Math.pow(Math.sin(t * Math.PI * 0.5), 0.8);
}
function exhaleCurve(t: number): number {
  // 呼气：开始较快，然后逐渐减缓（像叹息）
  return 1.0 - Math.pow(t, 1.3);
}
```

**问题 2: 周期参数切换时可能产生不连续**

```typescript
if (this.cycleElapsed >= totalDuration) {
    this.cycleElapsed -= totalDuration;
    this.generateCycleParams();
}
```

`generateCycleParams()` 使用 `Math.random()` 生成新参数。如果新周期的 duration 与上一个差异较大，`cycleElapsed` 可能已经远超新周期的起点，导致跳变。

**修复**:

```typescript
if (this.cycleElapsed >= totalDuration) {
    const overflow = this.cycleElapsed - totalDuration;
    this.generateCycleParams();
    // 将溢出时间应用到新周期
    const newTotal = (this.inhaleDuration / effectiveFreq) + (this.exhaleDuration / effectiveFreq);
    this.cycleElapsed = overflow % newTotal;
}
```

---

### 2.10 BehaviorDrive.ts -- 行为驱动

**评分**: 视觉品质 N/A | 情感表达 7/10 | 儿童适宜性 7/10

**优点**:
- 犹豫系统（hesitation）在重大状态变化时产生"部分承诺"行为
- Brownian motion 在闲置时逐渐增强
- Curiosity 系统让伴侣偶尔"好奇地"看向远处
- Neediness 系统在 15 秒无互动后开始积累

**问题**:

**问题 1: 犹豫系统使用 Math.random()**

```typescript
if (Math.random() < HESITATION_TRIGGER_PROBABILITY) {
    this.hesitationPhase = 0.6 + Math.random() * 0.4;
    this.hesitationDirection = Math.random() < 0.5 ? -1 : 1;
}
```

三个 `Math.random()` 调用会让犹豫行为看起来随机而非有机。应该用噪声来决定是否犹豫。

**修复**:

```typescript
// 用噪声决定犹豫触发
const hesitationNoise = noise3D(noiseTime * 0.5, 150, 0) * 0.5 + 0.5;
if (hesitationNoise < HESITATION_TRIGGER_PROBABILITY) {
    this.hesitationPhase = 0.6 + noise3D(noiseTime, 160, 0) * 0.2 + 0.2;
    this.hesitationDirection = noise3D(noiseTime, 170, 0) > 0 ? 1 : -1;
}
```

---

### 2.11 main.ts -- 层合成与主循环

**评分**: 视觉品质 5/10 | 情感表达 4/10 | 儿童适宜性 6/10

**合成顺序**:
```
DeepOcean (disableBlend, 直接写入)
→ Fluid (disableBlend, 直接写入 -- 覆盖了海洋！)
→ Residue (additiveBlend)
→ Particles (additiveBlend)
→ Companion (空函数)
```

**问题**:

**问题 1: Fluid 覆盖了 Deep Ocean**

`FluidLayer.render()` 使用 `renderer.disableBlend()`，这意味着流体 dye 纹理直接覆盖了深海背景。如果 dye 纹理大部分区域是黑色（没有注入 substance 的地方），深海背景就完全消失了。

**修复**: 流体层应该使用 alpha blending 或 screen blending。

```typescript
// FluidLayer.render() 中
renderer.setScreenBlend(); // 或自定义混合模式
// 或者在 dye 着色器中：
fragColor.a = max(max(fragColor.r, fragColor.g), fragColor.b); // 基于亮度的 alpha
```

**问题 2: 缺少后处理**

没有 bloom（泛光）、vignette（暗角）、或色彩分级。这些后处理效果对于"深海"氛围至关重要。

**建议**: 添加一个简单的后处理 pass。

```glsl
// post_process.frag
uniform sampler2D u_scene;
uniform vec2 u_resolution;
uniform float u_vignette;  // 0-1

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;
    vec4 color = texture(u_scene, uv);

    // Bloom: 简化的高斯模糊提取亮区
    vec4 bloom = vec4(0.0);
    float total = 0.0;
    for (int x = -3; x <= 3; x++) {
        for (int y = -3; y <= 3; y++) {
            vec2 offset = vec2(float(x), float(y)) / u_resolution * 3.0;
            vec4 sample = texture(u_scene, uv + offset);
            float brightness = max(max(sample.r, sample.g), sample.b);
            float weight = max(0.0, brightness - 0.5) * 2.0; // 只提取高亮
            bloom += sample * weight;
            total += weight;
        }
    }
    if (total > 0.0) bloom /= total;
    color.rgb += bloom.rgb * 0.3;

    // Vignette
    float dist = length((uv - 0.5) * 1.5);
    float vig = 1.0 - smoothstep(0.5, 1.2, dist) * u_vignette;
    color.rgb *= vig;

    // 色彩分级: 轻微推向蓝绿色调
    color.rgb = mix(color.rgb, color.rgb * vec3(0.95, 1.0, 1.05), 0.3);

    fragColor = color;
}
```

---

## 三、色彩调色板整体审查

### 当前色彩状态

| 元素 | 当前色彩 | 问题 |
|------|----------|------|
| 深海背景 | 极暗蓝 (0.01-0.15) | 太暗，对儿童压抑 |
| 伴侣中性态 | 冷蓝 (0.6, 0.7, 1.0) | 缺乏温暖感 |
| 伴侣负面态 | 深紫 (0.4, 0.2, 0.8) | 可以，但过于"魔法感" |
| 伴侣正面态 | 暖金 (1.0, 0.85, 0.5) | 好 |
| 粒子 | 蓝白 (0.4, 0.6, 0.9) | 单调 |
| 物质-碎裂 | 红 (0.8, 0.3, 0.3) | 缺乏层次 |
| 物质-柔软 | 蓝 (0.4, 0.6, 0.9) | 与粒子撞色 |
| 物质-浓密 | 绿 (0.3, 0.8, 0.4) | 过于"游戏化" |
| 物质-浑浊 | 棕 (0.7, 0.5, 0.3) | 可以 |

### 建议的统一色彩语言

整体色温应该更暖。深海不是冰冷的黑暗，而是温暖的、被微光照亮的深处。

```glsl
// 统一的深海色彩系统
const vec3 OCEAN_DEEP    = vec3(0.03, 0.05, 0.12);   // 深海底色 (微暖)
const vec3 OCEAN_MID     = vec3(0.06, 0.14, 0.28);   // 中层海水
const vec3 OCEAN_LIGHT   = vec3(0.10, 0.22, 0.35);   // 浅层海水
const vec3 BIOLUM_WARM   = vec3(0.20, 0.14, 0.06);   // 生物发光暖色
const vec3 BIOLUM_COOL   = vec3(0.06, 0.18, 0.25);   // 生物发光冷色
const vec3 COMPANION_NEUTRAL = vec3(0.80, 0.75, 0.70); // 伴侣中性 (温暖乳白)
const vec3 COMPANION_CALM    = vec3(1.00, 0.88, 0.55); // 伴侣平静 (暖金)
const vec3 COMPANION_STRESS  = vec3(0.50, 0.30, 0.65); // 伴侣压力 (柔和紫)
```

---

## 四、动画品质审查

### 4.1 呼吸动画

**当前状态**: 吸气/呼气通过 `u_breathPhase` 传递到 shader，用于控制伴侣大小和发光。

**问题**: 呼吸只影响 8% 的大小变化（`sin(phase/0.6 * PI) * 0.08`）。这在视觉上太微弱。

**建议**: 呼吸应该是伴侣最明显的动画，至少 15-20% 的大小变化，并伴随明显的发光脉动。

### 4.2 状态过渡

**当前状态**: 使用 exponential decay（`1 - e^(-speed * dt)`）进行状态插值。

**优点**: 帧率无关、平滑。

**问题**: 所有过渡都是指数衰减，没有"弹性"或"过冲"。一个生命体的状态变化应该有轻微的过冲和回弹。

**建议**: 为 volume 和 luminosity 添加轻微的 spring dynamics。

### 4.3 位置移动

**当前状态**: Brownian motion + noise wander + neediness pull。

**问题**: 移动速度太慢。伴侣的 `positionLerp` 使用 `1 - e^(-2.0 * dt)`，意味着每秒约 86% 的距离被覆盖。但目标本身也在缓慢移动，所以实际移动可能看起来像静止。

**建议**: 增加 Brownian motion 的幅度，并让伴侣在情绪变化时有更明显的位移反应。

---

## 五、反面部模式 (Anti-Pareidolia) 审查

这是最重要的设计约束之一。伴侣绝不能看起来像有脸。

### 当前措施
1. 3 个旋转 metaball -- **有风险**（见 2.2 节问题 1）
2. 多层 noise 扰动 -- **好**
3. 每个控制点独立噪声通道 -- **好**
4. 粒子分布持续随机化 -- **好**

### 风险评估

**高风险**: 当三个 metaball 转到特定角度形成三角形时，加上 `internalGlow` 的圆形对称性，大脑的面部检测电路可能被激活。

**中风险**: 当伴侣处于安静状态（高 stability、低 activation），噪声扰动最小，形体最接近对称圆，面部模式风险增加。

### 额外建议

1. **永远不要出现两个对称的高亮度区域** -- 这是面部检测的最强触发器。确保 `internalGlow` 被噪声充分扰动。
2. **添加第四或第五个 metaball** -- 三个点太容易形成三角形面部。五个或更多点更难被识别为面部。
3. **定期"融化"** -- 每隔 10-15 秒，伴侣的形状应该经历一次较大的形变（像水滴一样拉长或压扁），打断任何可能形成的稳定模式。

---

## 六、总结与优先级排序

### P0 -- 必须立即修复（当前无法正常工作）
1. 实现 `renderCompanion()` -- 将 companion_sdf.frag 连接到渲染管线
2. 连接 SubstanceRenderer 输出到视觉层
3. 修复 `ParticleLayer.render()` 使用实际伴侣状态

### P1 -- 高优先级（严重影响视觉品质）
4. Deep Ocean 色彩提亮 + 添加 caustics
5. Companion metaball 打破 120 度对称
6. Fluid layer 使用正确的混合模式（不覆盖深海）
7. 添加后处理（bloom + vignette）
8. 粒子尺寸翻倍 + 色彩随情绪变化

### P2 -- 中优先级（提升品质）
9. Companion 外部 glow
10. 残渣层添加空间扩散
11. 呼吸曲线改为非对称
12. 增加 glow particles 数量
13. 控制点改用黄金角分布

### P3 -- 低优先级（锦上添花）
14. Splat 着色器添加 noise 扰动
15. 状态过渡添加 spring dynamics
16. 定期"融化"打断稳定模式
17. 流体边界条件

---

审查完成。核心问题是：**精心编写的 shader 和行为系统没有被连接到渲染管线**。技术实现很扎实，但视觉输出需要大幅加强。深海需要更多光，伴侣需要更多生命感，整个世界需要更温暖的色彩。
