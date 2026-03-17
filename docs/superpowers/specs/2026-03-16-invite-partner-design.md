# 分享邀请另一半功能设计文档

## 概述

为"百日契约"小程序实现分享邀请另一半功能，用户可通过微信分享卡片邀请伴侣一起完成100天健康计划。

## 需求摘要

| 需求项 | 决策 |
|--------|------|
| 邀请方式 | 微信分享卡片 |
| 配对确认 | 需对方确认接受 |
| 新用户处理 | 注册后自动显示邀请待接受状态 |
| 已有伴侣处理 | 提示用户选择是否接受新邀请 |
| 邀请有效期 | 24小时 |
| 数据存储方案 | 独立邀请集合 |

---

## 数据模型

### 新建 `invitations` 集合

| 字段 | 类型 | 说明 |
|------|------|------|
| `_id` | string | 邀请ID（使用云开发生成的唯一ID） |
| `inviterId` | string | 邀请者用户ID |
| `inviterName` | string | 邀请者昵称（冗余存储，避免联表查询） |
| `inviterAvatar` | string | 邀请者头像URL（冗余存储） |
| `inviterRole` | string | 邀请者角色（boy/girl） |
| `status` | string | pending/accepted/rejected/expired/cancelled |
| `inviteeId` | string | 接受者用户ID（接受后填充） |
| `createdAt` | Date | 创建时间 |
| `expiresAt` | Date | 过期时间（创建后24小时） |
| `acceptedAt` | Date | 接受时间（接受后填充） |
| `rejectedAt` | Date | 拒绝时间（拒绝后填充） |

**状态说明：**
- `pending`: 等待接受
- `accepted`: 已接受
- `rejected`: 已拒绝
- `expired`: 已过期
- `cancelled`: 已取消

### 修改 `users` 集合

新增字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `partnerId` | string | 伴侣用户ID（可空） |
| `pairedAt` | Date | 配对时间（可空） |

**注意：** 移除原设计中的 `currentInviteId` 字段，改为通过查询 `invitations` 集合获取待处理邀请。

---

## 核心流程

### 流程1：发起邀请

```
用户点击"邀请另一半"
  → 检查是否已有伴侣
      → 有伴侣：弹出确认框
          → "你已有伴侣，确定要重新邀请吗？"
          → 确认：解除旧关系，继续
          → 取消：终止流程
      → 无伴侣：继续
  → 检查是否有进行中的邀请（status=pending）
      → 有：弹出确认框
          → "你有一个待接受的邀请，是否取消并发新邀请？"
          → 确认：取消旧邀请，创建新邀请
          → 取消：终止流程
      → 无：创建新邀请
  → 调用微信分享API
      → 成功：显示"邀请已发送"
      → 失败：提示"分享失败"，邀请记录保留（可再次分享）
```

### 流程2：接收邀请

```
用户点击分享卡片进入小程序（携带 inviteId 参数）
  → 查询邀请记录
      → 邀请不存在：提示"邀请不存在"，跳转首页
      → 邀请已过期（expiresAt < now）：
          → 更新状态为 expired
          → 提示"邀请已过期"，跳转首页
      → 邀请已取消/已接受/已拒绝：
          → 提示对应状态，跳转首页
      → 邀请有效：继续
  → 检查用户登录状态
      → 未登录：
          → 引导登录/注册
          → 注册成功后重新进入此流程
      → 已登录：继续
  → 检查是否自己邀请自己
      → 邀请者ID = 当前用户ID：提示"不能接受自己的邀请"，跳转首页
      → 不是自己：继续
  → 检查角色匹配
      → 邀请者角色 = 接收者角色：提示"只能邀请异性伴侣"，跳转首页
      → 角色匹配：继续
  → 检查接收者是否已有伴侣
      → 有伴侣：显示冲突提示（见流程3）
      → 无伴侣：显示邀请详情页
```

### 流程3：接受邀请

```
用户点击"接受邀请"
  → 再次检查邀请有效性（防止过期）
      → 无效：提示对应错误
  → 检查接收者是否已有伴侣
      → 有伴侣：弹出确认框
          → "你已有伴侣，接受新邀请将解除与旧伴侣的关系"
          → 确认：继续
          → 取消：终止流程
  → 检查邀请者是否已有伴侣
      → 有伴侣：弹出确认框
          → "对方已有伴侣，接受邀请将解除对方与旧伴侣的关系"
          → 确认：继续
          → 取消：终止流程
  → 使用云函数事务执行以下操作：
      1. 更新邀请状态为 accepted，填充 inviteeId、acceptedAt
      2. 更新邀请者的 partnerId、pairedAt
      3. 更新接受者的 partnerId、pairedAt
      4. 若有旧伴侣，清除其 partnerId、pairedAt
  → 显示"配对成功"，跳转到首页
```

### 流程4：拒绝邀请

```
用户点击"拒绝"
  → 更新邀请状态为 rejected，填充 rejectedAt
  → 显示"已拒绝邀请"，跳转到首页
```

### 流程5：取消邀请

```
邀请者点击"取消邀请"
  → 更新邀请状态为 cancelled
  → 显示"邀请已取消"，刷新页面状态
```

### 流程6：邀请过期

```
查询邀请时检查 expiresAt
  → 若 expiresAt < now 且 status = pending
      → 更新状态为 expired
      → 返回"邀请已过期"
```

### 流程7：邀请者查看结果

```
邀请者进入邀请页面
  → 查询自己发出的邀请
      → 无邀请：显示"发起邀请"界面
      → pending：显示倒计时和"分享/取消"按钮
      → accepted：显示"对方已接受"，跳转到伴侣页面
      → rejected：显示"对方已拒绝"，提示可重新发起
      → expired：显示"邀请已过期"，提示可重新发起
      → cancelled：显示"邀请已取消"，提示可重新发起
```

---

## 页面与UI

### 新增页面

| 页面 | 路径 | 说明 |
|------|------|------|
| 邀请页面 | `/pages/invite/index` | 发起邀请、查看邀请状态 |
| 邀请接受页 | `/pages/invite-accept/index` | 接收方查看邀请详情、接受/拒绝 |

### 修改现有页面

| 页面 | 修改内容 |
|------|----------|
| `partner` | 添加"邀请另一半"按钮入口 |
| `setup` | 注册完成后检查是否有待处理邀请 |
| `home` | 未配对时显示邀请提示 |
| `home/index.js` | 添加检查待处理邀请逻辑 |

### UI 界面设计

**邀请发起页** (`/pages/invite/index`)

状态1：无邀请
```
┌─────────────────────────┐
│      邀请另一半          │
├─────────────────────────┤
│                         │
│   [插图]                │
│   "邀请你的另一半        │
│    一起完成100天计划"    │
│                         │
│   [发起邀请] 按钮        │
│                         │
└─────────────────────────┘
```

状态2：等待接受
```
┌─────────────────────────┐
│      邀请另一半          │
├─────────────────────────┤
│                         │
│   "等待对方接受..."      │
│   剩余时间: 23:45:12     │
│                         │
│   [分享给另一半] 按钮    │
│   [取消邀请] 按钮        │
│                         │
└─────────────────────────┘
```

状态3：已接受
```
┌─────────────────────────┐
│      邀请另一半          │
├─────────────────────────┤
│                         │
│   [伴侣头像]            │
│   "对方已接受邀请"       │
│   "你们已成功配对！"     │
│                         │
│   [查看伴侣] 按钮        │
│                         │
└─────────────────────────┘
```

状态4：已拒绝/已过期/已取消
```
┌─────────────────────────┐
│      邀请另一半          │
├─────────────────────────┤
│                         │
│   "邀请已过期/被拒绝"    │
│   "可以重新发起邀请"     │
│                         │
│   [重新邀请] 按钮        │
│                         │
└─────────────────────────┘
```

**邀请接受页** (`/pages/invite-accept/index`)

状态1：邀请有效
```
┌─────────────────────────┐
│      邀请详情            │
├─────────────────────────┤
│                         │
│   [邀请者头像]           │
│   "小明 邀请你一起完成   │
│    100天健康计划"        │
│                         │
│   邀请时间: 2小时前      │
│   剩余时间: 22小时       │
│                         │
│   [接受邀请] 按钮        │
│   [拒绝] 按钮            │
│                         │
└─────────────────────────┘
```

状态2：已有伴侣冲突
```
┌─────────────────────────┐
│      邀请详情            │
├─────────────────────────┤
│                         │
│   [邀请者头像]           │
│   "小明 邀请你一起完成   │
│    100天健康计划"        │
│                         │
│   ⚠️ 你已有伴侣          │
│   "接受新邀请将解除与    │
│    当前伴侣的关系"       │
│                         │
│   [接受并更换伴侣] 按钮  │
│   [拒绝] 按钮            │
│                         │
└─────────────────────────┘
```

状态3：邀请无效（过期/已取消/已接受等）
```
┌─────────────────────────┐
│      邀请详情            │
├─────────────────────────┤
│                         │
│   ❌                    │
│   "邀请已过期/不存在"    │
│                         │
│   [返回首页] 按钮        │
│                         │
└─────────────────────────┘
```

---

## 技术实现

### 分享卡片配置

```javascript
{
  title: '邀请你一起完成100天健康计划',
  path: '/pages/invite-accept/index?inviteId=xxx',
  imageUrl: '/images/share-invite.png'
}
```

### 邀请ID安全性

- 使用云开发自动生成的 `_id`，具有足够随机性
- 不暴露用户敏感信息

### 数据库操作（db.js 扩展）

| 方法 | 说明 |
|------|------|
| `createInvite(user)` | 创建邀请，传入用户对象（含id、name、avatar、role） |
| `getInviteById(inviteId)` | 获取邀请详情（含过期检查和状态更新） |
| `getMyInvite(userId)` | 获取用户发出的最新邀请 |
| `cancelInvite(inviteId, userId)` | 取消邀请（需验证邀请者身份） |
| `rejectInvite(inviteId, userId)` | 拒绝邀请（更新状态） |

### 云函数：acceptInvite

使用云函数处理接受邀请，保证事务一致性：

```javascript
// cloudfunctions/acceptInvite/index.js
exports.main = async (event, context) => {
  const { inviteId, userId } = event
  const db = cloud.database()
  const _ = db.command

  return await db.runTransaction(async transaction => {
    // 1. 获取邀请信息
    const invite = await transaction.collection('invitations').doc(inviteId).get()

    // 2. 验证邀请有效性
    // ...

    // 3. 获取双方用户信息
    const inviter = await transaction.collection('users').doc(invite.inviterId).get()
    const invitee = await transaction.collection('users').doc(userId).get()

    // 4. 处理旧伴侣关系
    // ...

    // 5. 更新邀请状态
    await transaction.collection('invitations').doc(inviteId).update({
      data: { status: 'accepted', inviteeId: userId, acceptedAt: new Date() }
    })

    // 6. 更新双方用户记录
    await transaction.collection('users').doc(invite.inviterId).update({
      data: { partnerId: userId, pairedAt: new Date() }
    })
    await transaction.collection('users').doc(userId).update({
      data: { partnerId: invite.inviterId, pairedAt: new Date() }
    })

    return { success: true }
  })
}
```

### 过期处理策略

采用懒过期方式：
- 查询邀请时检查 `expiresAt`
- 若已过期且状态为 `pending`，更新状态为 `expired`
- 不需要定时任务，简化实现

---

## 文件变更清单

### 新增文件

| 文件 | 说明 |
|------|------|
| `miniprogram/pages/invite/index.js` | 邀请页面逻辑 |
| `miniprogram/pages/invite/index.wxml` | 邀请页面模板 |
| `miniprogram/pages/invite/index.wxss` | 邀请页面样式 |
| `miniprogram/pages/invite/index.json` | 邀请页面配置 |
| `miniprogram/pages/invite-accept/index.js` | 邀请接受页逻辑 |
| `miniprogram/pages/invite-accept/index.wxml` | 邀请接受页模板 |
| `miniprogram/pages/invite-accept/index.wxss` | 邀请接受页样式 |
| `miniprogram/pages/invite-accept/index.json` | 邀请接受页配置 |
| `miniprogram/images/share-invite.png` | 分享卡片图片 |
| `cloudfunctions/acceptInvite/index.js` | 接受邀请云函数 |
| `cloudfunctions/acceptInvite/package.json` | 云函数依赖配置 |

### 修改文件

| 文件 | 修改内容 |
|------|----------|
| `miniprogram/utils/db.js` | 新增邀请相关数据库操作方法、添加 INVITATIONS 常量 |
| `miniprogram/pages/partner/index.wxml` | 添加邀请按钮入口 |
| `miniprogram/pages/partner/index.js` | 添加邀请跳转逻辑 |
| `miniprogram/pages/setup/index.js` | 注册完成后检查待处理邀请 |
| `miniprogram/pages/home/index.wxml` | 未配对时显示邀请提示 |
| `miniprogram/pages/home/index.js` | 添加检查待处理邀请逻辑 |
| `miniprogram/app.json` | 注册新页面路由 |