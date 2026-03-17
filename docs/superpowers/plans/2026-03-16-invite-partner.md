# 分享邀请另一半功能实现计划

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现微信分享卡片邀请另一半功能，支持24小时有效期、对方确认接受、配对关系建立。

**Architecture:** 创建独立的invitations集合管理邀请记录，通过云函数事务处理配对操作，新增两个页面处理邀请发起和接受流程。

**Tech Stack:** 微信小程序原生开发、微信云开发数据库、云函数事务

---

## 文件结构

```
miniprogram/
├── pages/
│   ├── invite/           # 新增：邀请页面
│   │   ├── index.js
│   │   ├── index.wxml
│   │   ├── index.wxss
│   │   └── index.json
│   ├── invite-accept/    # 新增：邀请接受页面
│   │   ├── index.js
│   │   ├── index.wxml
│   │   ├── index.wxss
│   │   └── index.json
│   ├── partner/          # 修改：添加邀请按钮
│   ├── setup/            # 修改：注册后检查邀请
│   └── home/             # 修改：未配对提示
├── utils/
│   └── db.js             # 修改：添加邀请数据库操作
└── app.json              # 修改：注册新页面

cloudfunctions/
└── acceptInvite/         # 新增：接受邀请云函数
    ├── index.js
    └── package.json
```

---

## Chunk 1: 数据库层

### Task 1: 扩展 db.js 添加邀请集合常量和初始化

**Files:**
- Modify: `miniprogram/utils/db.js:10-13`

- [ ] **Step 1: 添加 INVITATIONS 常量**

在 `COLLECTIONS` 对象中添加邀请集合名称：

```javascript
const COLLECTIONS = {
  USERS: 'users',
  CHECKINS: 'checkins',
  INVITATIONS: 'invitations'
};
```

- [ ] **Step 2: 修改 initCollections 函数**

在 `initCollections` 函数中添加邀请集合的初始化：

```javascript
async function initCollections() {
  if (collectionsInitialized) return true;

  try {
    const res = await wx.cloud.callFunction({
      name: 'quickstartFunctions',
      data: {
        type: 'createCollection',
        collectionName: COLLECTIONS.USERS
      }
    });

    if (res.result && res.result.success) {
      // 创建打卡记录集合
      await wx.cloud.callFunction({
        name: 'quickstartFunctions',
        data: {
          type: 'createCollection',
          collectionName: COLLECTIONS.CHECKINS
        }
      });
      // 创建邀请集合
      await wx.cloud.callFunction({
        name: 'quickstartFunctions',
        data: {
          type: 'createCollection',
          collectionName: COLLECTIONS.INVITATIONS
        }
      });
      collectionsInitialized = true;
      return true;
    }
  } catch (err) {
    console.error('初始化集合失败:', err);
    return false;
  }
}
```

---

### Task 2: 添加 inviteDB 数据库操作对象

**Files:**
- Modify: `miniprogram/utils/db.js:230` (在 checkinDB 之后添加)

- [ ] **Step 1: 创建 inviteDB 对象**

在 `checkinDB` 对象之后，`formatDate` 函数之前添加：

```javascript
/**
 * 邀请相关操作
 */
const inviteDB = {
  /**
   * 创建邀请
   * @param {Object} user - 用户对象 { id, name, avatar, role }
   */
  async create(user) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24小时后过期

    return await db.collection(COLLECTIONS.INVITATIONS).add({
      data: {
        inviterId: user.id,
        inviterName: user.name,
        inviterAvatar: user.avatar,
        inviterRole: user.role,
        status: 'pending',
        inviteeId: null,
        createdAt: db.serverDate(),
        expiresAt: expiresAt,
        acceptedAt: null,
        rejectedAt: null
      }
    });
  },

  /**
   * 根据ID获取邀请详情（含过期检查）
   * @param {string} inviteId - 邀请ID
   */
  async getById(inviteId) {
    try {
      const res = await db.collection(COLLECTIONS.INVITATIONS).doc(inviteId).get();
      const invite = res.data;

      // 检查是否过期
      if (invite && invite.status === 'pending') {
        const now = new Date();
        const expiresAt = new Date(invite.expiresAt);
        if (now > expiresAt) {
          // 更新状态为已过期
          await db.collection(COLLECTIONS.INVITATIONS).doc(inviteId).update({
            data: { status: 'expired' }
          });
          invite.status = 'expired';
        }
      }

      return invite;
    } catch (err) {
      if (err.errCode === -502005 || err.errCode === -1) {
        return null;
      }
      throw err;
    }
  },

  /**
   * 获取用户发出的最新邀请
   * @param {string} userId - 用户ID
   */
  async getMyInvite(userId) {
    try {
      const res = await db.collection(COLLECTIONS.INVITATIONS)
        .where({ inviterId: userId })
        .orderBy('createdAt', 'desc')
        .limit(1)
        .get();

      const invite = res.data[0];

      // 检查是否过期
      if (invite && invite.status === 'pending') {
        const now = new Date();
        const expiresAt = new Date(invite.expiresAt);
        if (now > expiresAt) {
          await db.collection(COLLECTIONS.INVITATIONS).doc(invite._id).update({
            data: { status: 'expired' }
          });
          invite.status = 'expired';
        }
      }

      return invite || null;
    } catch (err) {
      if (err.errCode === -502005) {
        return null;
      }
      throw err;
    }
  },

  /**
   * 取消邀请
   * @param {string} inviteId - 邀请ID
   * @param {string} userId - 用户ID（验证邀请者身份）
   */
  async cancel(inviteId, userId) {
    const invite = await this.getById(inviteId);
    if (!invite) {
      throw new Error('邀请不存在');
    }
    if (invite.inviterId !== userId) {
      throw new Error('无权操作此邀请');
    }
    if (invite.status !== 'pending') {
      throw new Error('邀请状态不可取消');
    }

    return await db.collection(COLLECTIONS.INVITATIONS).doc(inviteId).update({
      data: { status: 'cancelled' }
    });
  },

  /**
   * 拒绝邀请
   * @param {string} inviteId - 邀请ID
   */
  async reject(inviteId) {
    const invite = await this.getById(inviteId);
    if (!invite) {
      throw new Error('邀请不存在');
    }
    if (invite.status !== 'pending') {
      throw new Error('邀请状态不可拒绝');
    }

    return await db.collection(COLLECTIONS.INVITATIONS).doc(inviteId).update({
      data: {
        status: 'rejected',
        rejectedAt: db.serverDate()
      }
    });
  },

  /**
   * 取消用户所有待处理的邀请
   * @param {string} userId - 用户ID
   */
  async cancelPendingInvites(userId) {
    try {
      return await db.collection(COLLECTIONS.INVITATIONS)
        .where({
          inviterId: userId,
          status: 'pending'
        })
        .update({
          data: { status: 'cancelled' }
        });
    } catch (err) {
      console.error('取消邀请失败:', err);
      return null;
    }
  }
};
```

- [ ] **Step 2: 更新 module.exports**

修改 `module.exports` 添加 `inviteDB`：

```javascript
module.exports = {
  db,
  _,
  userDB,
  checkinDB,
  inviteDB,
  initCollections,
  checkCollectionExists,
  formatDate,
  formatDisplayDate,
  getDaysDiff,
  getCalendarDays,
  COLLECTIONS
};
```

- [ ] **Step 3: 提交代码**

```bash
git add miniprogram/utils/db.js
git commit -m "feat(db): add inviteDB for invitation operations"
```

---

## Chunk 2: 云函数

### Task 3: 创建 acceptInvite 云函数

**Files:**
- Create: `cloudfunctions/acceptInvite/index.js`
- Create: `cloudfunctions/acceptInvite/package.json`

- [ ] **Step 1: 创建云函数目录和 package.json**

```bash
mkdir -p cloudfunctions/acceptInvite
```

创建 `cloudfunctions/acceptInvite/package.json`：

```json
{
  "name": "acceptInvite",
  "version": "1.0.0",
  "description": "接受邀请云函数",
  "main": "index.js",
  "dependencies": {
    "wx-server-sdk": "~2.6.3"
  }
}
```

- [ ] **Step 2: 创建云函数入口文件**

创建 `cloudfunctions/acceptInvite/index.js`：

```javascript
const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

/**
 * 接受邀请云函数
 * 使用事务保证数据一致性
 */
exports.main = async (event, context) => {
  const { inviteId, userId } = event;

  if (!inviteId || !userId) {
    return { success: false, errMsg: '参数错误' };
  }

  try {
    const result = await db.runTransaction(async transaction => {
      // 1. 获取邀请信息
      const inviteRes = await transaction.collection('invitations').doc(inviteId).get();
      const invite = inviteRes.data;

      if (!invite) {
        throw new Error('邀请不存在');
      }

      // 2. 验证邀请有效性
      if (invite.status !== 'pending') {
        throw new Error('邀请已被处理');
      }

      const now = new Date();
      const expiresAt = new Date(invite.expiresAt);
      if (now > expiresAt) {
        throw new Error('邀请已过期');
      }

      // 3. 不能接受自己的邀请
      if (invite.inviterId === userId) {
        throw new Error('不能接受自己的邀请');
      }

      // 4. 获取双方用户信息
      const inviterRes = await transaction.collection('users').where({
        uid: invite.inviterId
      }).get();

      const inviteeRes = await transaction.collection('users').where({
        uid: userId
      }).get();

      const inviter = inviterRes.data[0];
      const invitee = inviteeRes.data[0];

      if (!inviter || !invitee) {
        throw new Error('用户信息不存在');
      }

      // 5. 检查角色匹配（异性才能配对）
      if (inviter.role === invitee.role) {
        throw new Error('只能邀请异性伴侣');
      }

      // 6. 处理旧伴侣关系
      // 如果邀请者有旧伴侣，解除关系
      if (inviter.partnerId) {
        await transaction.collection('users').where({
          uid: inviter.partnerId
        }).update({
          data: {
            partnerId: _.remove(),
            pairedAt: _.remove()
          }
        });
      }

      // 如果接受者有旧伴侣，解除关系
      if (invitee.partnerId) {
        await transaction.collection('users').where({
          uid: invitee.partnerId
        }).update({
          data: {
            partnerId: _.remove(),
            pairedAt: _.remove()
          }
        });
      }

      // 7. 更新邀请状态
      await transaction.collection('invitations').doc(inviteId).update({
        data: {
          status: 'accepted',
          inviteeId: userId,
          acceptedAt: db.serverDate()
        }
      });

      // 8. 更新双方用户记录
      const pairedAt = db.serverDate();

      await transaction.collection('users').where({
        uid: invite.inviterId
      }).update({
        data: {
          partnerId: userId,
          pairedAt: pairedAt
        }
      });

      await transaction.collection('users').where({
        uid: userId
      }).update({
        data: {
          partnerId: invite.inviterId,
          pairedAt: pairedAt
        }
      });

      return { success: true };
    });

    return result;
  } catch (err) {
    console.error('接受邀请失败:', err);
    return {
      success: false,
      errMsg: err.message || '接受邀请失败'
    };
  }
};
```

- [ ] **Step 3: 提交代码**

```bash
git add cloudfunctions/acceptInvite/
git commit -m "feat(cloud): add acceptInvite cloud function with transaction"
```

---

## Chunk 3: 邀请发起页面

### Task 4: 创建邀请页面配置和样式

**Files:**
- Create: `miniprogram/pages/invite/index.json`
- Create: `miniprogram/pages/invite/index.wxss`

- [ ] **Step 1: 创建页面目录**

```bash
mkdir -p miniprogram/pages/invite
```

- [ ] **Step 2: 创建页面配置文件**

创建 `miniprogram/pages/invite/index.json`：

```json
{
  "usingComponents": {
    "tab-bar": "/components/tab-bar/index"
  },
  "navigationBarTitleText": "邀请另一半"
}
```

- [ ] **Step 3: 创建页面样式文件**

创建 `miniprogram/pages/invite/index.wxss`：

```css
/* pages/invite/index.wxss */
.invite-page {
  min-height: 100vh;
  background: #f9fafb;
  padding: 32rpx;
  padding-bottom: 200rpx;
}

/* 空状态 - 无邀请 */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 120rpx 48rpx;
  text-align: center;
}

.empty-icon {
  font-size: 120rpx;
  margin-bottom: 48rpx;
}

.empty-title {
  font-size: 36rpx;
  font-weight: bold;
  color: #374151;
  margin-bottom: 16rpx;
}

.empty-desc {
  font-size: 28rpx;
  color: #9ca3af;
  margin-bottom: 48rpx;
}

/* 邀请卡片 */
.invite-card {
  background: #fff;
  border-radius: 24rpx;
  padding: 48rpx;
  margin-bottom: 32rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.05);
}

.invite-status {
  text-align: center;
  margin-bottom: 32rpx;
}

.status-icon {
  font-size: 80rpx;
  margin-bottom: 24rpx;
}

.status-text {
  font-size: 32rpx;
  font-weight: bold;
  color: #374151;
  margin-bottom: 16rpx;
}

.countdown {
  font-size: 28rpx;
  color: #6b7280;
}

.countdown-time {
  color: #f43f5e;
  font-weight: bold;
}

/* 成功状态 */
.success-info {
  display: flex;
  align-items: center;
  gap: 24rpx;
  padding: 24rpx;
  background: #d1fae5;
  border-radius: 16rpx;
  margin-bottom: 32rpx;
}

.partner-avatar {
  width: 80rpx;
  height: 80rpx;
  border-radius: 50%;
}

.partner-name {
  font-size: 28rpx;
  font-weight: bold;
  color: #059669;
}

/* 按钮组 */
.btn-group {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.btn-primary {
  background: linear-gradient(135deg, #f43f5e 0%, #ec4899 100%);
  color: #fff;
  font-size: 32rpx;
  font-weight: bold;
  padding: 28rpx;
  border-radius: 16rpx;
  text-align: center;
  border: none;
}

.btn-primary::after {
  border: none;
}

.btn-secondary {
  background: #fff;
  color: #6b7280;
  font-size: 28rpx;
  padding: 24rpx;
  border-radius: 16rpx;
  text-align: center;
  border: 2rpx solid #e5e7eb;
}

.btn-outline {
  background: transparent;
  color: #f43f5e;
  font-size: 28rpx;
  padding: 24rpx;
  border-radius: 16rpx;
  text-align: center;
  border: 2rpx solid #f43f5e;
}
```

---

### Task 5: 创建邀请页面模板

**Files:**
- Create: `miniprogram/pages/invite/index.wxml`

- [ ] **Step 1: 创建页面模板**

创建 `miniprogram/pages/invite/index.wxml`：

```xml
<!-- pages/invite/index.wxml -->
<view class="invite-page">
  <!-- 无邀请状态 -->
  <block wx:if="{{!invite}}">
    <view class="empty-state">
      <view class="empty-icon">💌</view>
      <text class="empty-title">邀请你的另一半</text>
      <text class="empty-desc">一起完成100天健康计划</text>
      <button class="btn-primary" bindtap="handleCreateInvite">发起邀请</button>
    </view>
  </block>

  <!-- 等待接受状态 -->
  <block wx:elif="{{invite.status === 'pending'}}">
    <view class="invite-card">
      <view class="invite-status">
        <view class="status-icon">⏳</view>
        <text class="status-text">等待对方接受...</text>
        <text class="countdown">剩余时间: <text class="countdown-time">{{countdown}}</text></text>
      </view>

      <view class="btn-group">
        <button class="btn-primary" bindtap="handleShare">分享给另一半</button>
        <button class="btn-outline" bindtap="handleCancel">取消邀请</button>
      </view>
    </view>
  </block>

  <!-- 已接受状态 -->
  <block wx:elif="{{invite.status === 'accepted'}}">
    <view class="invite-card">
      <view class="invite-status">
        <view class="status-icon">💕</view>
        <text class="status-text">对方已接受邀请</text>
        <text class="countdown">你们已成功配对！</text>
      </view>

      <view class="success-info" wx:if="{{partnerProfile}}">
        <image class="partner-avatar" src="{{partnerProfile.avatar || '/images/default-avatar.png'}}" mode="aspectFill"></image>
        <text class="partner-name">{{partnerProfile.name}}</text>
      </view>

      <button class="btn-primary" bindtap="goToPartner">查看伴侣</button>
    </view>
  </block>

  <!-- 已拒绝/已过期/已取消状态 -->
  <block wx:else>
    <view class="invite-card">
      <view class="invite-status">
        <view class="status-icon">{{invite.status === 'rejected' ? '😢' : '⏰'}}</view>
        <text class="status-text">
          {{invite.status === 'rejected' ? '对方已拒绝' : invite.status === 'expired' ? '邀请已过期' : '邀请已取消'}}
        </text>
        <text class="countdown">可以重新发起邀请</text>
      </view>

      <button class="btn-primary" bindtap="handleCreateInvite">重新邀请</button>
    </view>
  </block>

  <!-- Tab Bar -->
  <tab-bar activeTab="partner"></tab-bar>
</view>
```

---

### Task 6: 创建邀请页面逻辑

**Files:**
- Create: `miniprogram/pages/invite/index.js`

- [ ] **Step 1: 创建页面逻辑**

创建 `miniprogram/pages/invite/index.js`：

```javascript
// pages/invite/index.js
const { inviteDB, userDB } = require('../../utils/db');

Page({
  data: {
    invite: null,
    profile: null,
    partnerProfile: null,
    countdown: '',
    countdownTimer: null
  },

  onLoad() {
    this.loadUserData();
  },

  onShow() {
    this.loadUserData();
  },

  onUnload() {
    // 清除定时器
    if (this.data.countdownTimer) {
      clearInterval(this.data.countdownTimer);
    }
  },

  async loadUserData() {
    try {
      const userInfo = wx.getStorageSync('userInfo');
      const profile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      if (!profile) {
        wx.redirectTo({ url: '/pages/setup/index' });
        return;
      }

      this.setData({ profile });

      // 获取用户发出的最新邀请
      const invite = await inviteDB.getMyInvite(userInfo.uid);

      // 如果邀请已接受，获取伴侣信息
      let partnerProfile = null;
      if (invite && invite.status === 'accepted') {
        partnerProfile = await userDB.get(invite.inviteeId);
      }

      this.setData({ invite, partnerProfile });

      // 如果是等待状态，启动倒计时
      if (invite && invite.status === 'pending') {
        this.startCountdown(invite.expiresAt);
      }
    } catch (err) {
      console.error('加载数据失败:', err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  startCountdown(expiresAt) {
    // 清除旧定时器
    if (this.data.countdownTimer) {
      clearInterval(this.data.countdownTimer);
    }

    const updateCountdown = () => {
      const now = new Date();
      const expire = new Date(expiresAt);
      const diff = expire - now;

      if (diff <= 0) {
        clearInterval(this.data.countdownTimer);
        this.setData({ countdown: '已过期' });
        // 刷新数据
        this.loadUserData();
        return;
      }

      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);

      this.setData({
        countdown: `${hours}小时${minutes}分${seconds}秒`
      });
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    this.setData({ countdownTimer: timer });
  },

  async handleCreateInvite() {
    const { profile } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!userInfo || !profile) {
      wx.showToast({ title: '请先完善资料', icon: 'none' });
      return;
    }

    try {
      wx.showLoading({ title: '创建邀请...' });

      // 检查是否有进行中的邀请
      const existingInvite = await inviteDB.getMyInvite(userInfo.uid);
      if (existingInvite && existingInvite.status === 'pending') {
        wx.hideLoading();
        wx.showModal({
          title: '提示',
          content: '你有一个待接受的邀请，是否取消并发新邀请？',
          success: async (res) => {
            if (res.confirm) {
              await inviteDB.cancel(existingInvite._id, userInfo.uid);
              await this.doCreateInvite(userInfo, profile);
            }
          }
        });
        return;
      }

      await this.doCreateInvite(userInfo, profile);
    } catch (err) {
      wx.hideLoading();
      console.error('创建邀请失败:', err);
      wx.showToast({ title: '创建失败', icon: 'none' });
    }
  },

  async doCreateInvite(userInfo, profile) {
    // 创建邀请
    const res = await inviteDB.create({
      id: userInfo.uid,
      name: profile.name || userInfo.name || '匿名用户',
      avatar: userInfo.avatar || '',
      role: profile.role
    });

    wx.hideLoading();

    // 刷新数据
    await this.loadUserData();

    // 直接触发分享
    this.handleShare();
  },

  handleShare() {
    // 分享需要用户主动触发，这里只显示提示
    wx.showToast({
      title: '请点击右上角分享',
      icon: 'none',
      duration: 2000
    });
  },

  async handleCancel() {
    const { invite } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!invite) return;

    wx.showModal({
      title: '确认取消',
      content: '确定要取消邀请吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await inviteDB.cancel(invite._id, userInfo.uid);
            wx.showToast({ title: '已取消', icon: 'success' });
            this.loadUserData();
          } catch (err) {
            wx.showToast({ title: '取消失败', icon: 'none' });
          }
        }
      }
    });
  },

  goToPartner() {
    wx.switchTab({ url: '/pages/partner/index' });
  },

  // 分享配置
  onShareAppMessage() {
    const { invite, profile } = this.data;
    if (!invite) return {};

    return {
      title: `${profile.name || '我'}邀请你一起完成100天健康计划`,
      path: `/pages/invite-accept/index?inviteId=${invite._id}`,
      imageUrl: '/images/share-invite.png'
    };
  }
});
```

- [ ] **Step 2: 提交代码**

```bash
git add miniprogram/pages/invite/
git commit -m "feat(pages): add invite page for creating and managing invitations"
```

---

## Chunk 4: 邀请接受页面

### Task 7: 创建邀请接受页面配置和样式

**Files:**
- Create: `miniprogram/pages/invite-accept/index.json`
- Create: `miniprogram/pages/invite-accept/index.wxss`

- [ ] **Step 1: 创建页面目录**

```bash
mkdir -p miniprogram/pages/invite-accept
```

- [ ] **Step 2: 创建页面配置文件**

创建 `miniprogram/pages/invite-accept/index.json`：

```json
{
  "navigationBarTitleText": "邀请详情"
}
```

- [ ] **Step 3: 创建页面样式文件**

创建 `miniprogram/pages/invite-accept/index.wxss`：

```css
/* pages/invite-accept/index.wxss */
.invite-accept-page {
  min-height: 100vh;
  background: linear-gradient(180deg, #fff1f2 0%, #f9fafb 30%);
  padding: 48rpx 32rpx;
}

.invite-card {
  background: #fff;
  border-radius: 32rpx;
  padding: 48rpx;
  text-align: center;
  box-shadow: 0 8rpx 32rpx rgba(0, 0, 0, 0.08);
  margin-bottom: 32rpx;
}

.inviter-avatar {
  width: 160rpx;
  height: 160rpx;
  border-radius: 50%;
  margin-bottom: 32rpx;
  border: 4rpx solid #f43f5e;
}

.inviter-name {
  font-size: 36rpx;
  font-weight: bold;
  color: #1f2937;
  margin-bottom: 16rpx;
}

.invite-message {
  font-size: 28rpx;
  color: #6b7280;
  line-height: 1.6;
  margin-bottom: 32rpx;
}

.invite-info {
  display: flex;
  justify-content: center;
  gap: 48rpx;
  padding: 24rpx 0;
  border-top: 1rpx solid #f3f4f6;
  border-bottom: 1rpx solid #f3f4f6;
  margin-bottom: 32rpx;
}

.info-item {
  text-align: center;
}

.info-label {
  font-size: 22rpx;
  color: #9ca3af;
  display: block;
  margin-bottom: 8rpx;
}

.info-value {
  font-size: 28rpx;
  font-weight: bold;
  color: #374151;
}

/* 冲突提示 */
.conflict-tip {
  background: #fef3c7;
  border-radius: 16rpx;
  padding: 24rpx;
  margin-bottom: 32rpx;
}

.conflict-icon {
  font-size: 32rpx;
  margin-right: 12rpx;
}

.conflict-text {
  font-size: 24rpx;
  color: #92400e;
  line-height: 1.5;
}

/* 按钮组 */
.btn-group {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.btn-accept {
  background: linear-gradient(135deg, #f43f5e 0%, #ec4899 100%);
  color: #fff;
  font-size: 32rpx;
  font-weight: bold;
  padding: 28rpx;
  border-radius: 16rpx;
  border: none;
}

.btn-accept::after {
  border: none;
}

.btn-reject {
  background: #fff;
  color: #6b7280;
  font-size: 28rpx;
  padding: 24rpx;
  border-radius: 16rpx;
  border: 2rpx solid #e5e7eb;
}

/* 错误状态 */
.error-state {
  text-align: center;
  padding: 80rpx 48rpx;
}

.error-icon {
  font-size: 100rpx;
  margin-bottom: 32rpx;
}

.error-title {
  font-size: 32rpx;
  font-weight: bold;
  color: #374151;
  margin-bottom: 16rpx;
}

.error-desc {
  font-size: 28rpx;
  color: #9ca3af;
  margin-bottom: 48rpx;
}

.btn-home {
  background: #f43f5e;
  color: #fff;
  font-size: 28rpx;
  padding: 24rpx 64rpx;
  border-radius: 16rpx;
  border: none;
}
```

---

### Task 8: 创建邀请接受页面模板和逻辑

**Files:**
- Create: `miniprogram/pages/invite-accept/index.wxml`
- Create: `miniprogram/pages/invite-accept/index.js`

- [ ] **Step 1: 创建页面模板**

创建 `miniprogram/pages/invite-accept/index.wxml`：

```xml
<!-- pages/invite-accept/index.wxml -->
<view class="invite-accept-page">
  <!-- 加载中 -->
  <view wx:if="{{loading}}" class="error-state">
    <text class="error-title">加载中...</text>
  </view>

  <!-- 错误状态 -->
  <view wx:elif="{{error}}" class="error-state">
    <view class="error-icon">❌</view>
    <text class="error-title">{{error}}</text>
    <button class="btn-home" bindtap="goHome">返回首页</button>
  </view>

  <!-- 邀请详情 -->
  <view wx:else class="invite-card">
    <image
      class="inviter-avatar"
      src="{{invite.inviterAvatar || '/images/default-avatar.png'}}"
      mode="aspectFill"
    ></image>

    <text class="inviter-name">{{invite.inviterName}}</text>
    <text class="invite-message">邀请你一起完成100天健康计划</text>

    <view class="invite-info">
      <view class="info-item">
        <text class="info-label">邀请时间</text>
        <text class="info-value">{{createdTime}}</text>
      </view>
      <view class="info-item">
        <text class="info-label">剩余时间</text>
        <text class="info-value">{{remainingTime}}</text>
      </view>
    </view>

    <!-- 冲突提示 -->
    <view wx:if="{{hasPartner}}" class="conflict-tip">
      <text class="conflict-icon">⚠️</text>
      <text class="conflict-text">你已有伴侣，接受新邀请将解除与当前伴侣的关系</text>
    </view>

    <!-- 按钮组 -->
    <view class="btn-group">
      <button class="btn-accept" bindtap="handleAccept">
        {{hasPartner ? '接受并更换伴侣' : '接受邀请'}}
      </button>
      <button class="btn-reject" bindtap="handleReject">拒绝</button>
    </view>
  </view>
</view>
```

- [ ] **Step 2: 创建页面逻辑**

创建 `miniprogram/pages/invite-accept/index.js`：

```javascript
// pages/invite-accept/index.js
const { inviteDB, userDB, formatDisplayDate } = require('../../utils/db');

Page({
  data: {
    loading: true,
    error: null,
    invite: null,
    inviteId: null,
    profile: null,
    hasPartner: false,
    createdTime: '',
    remainingTime: ''
  },

  onLoad(options) {
    const { inviteId } = options;
    if (!inviteId) {
      this.setData({ loading: false, error: '邀请不存在' });
      return;
    }

    this.setData({ inviteId });
    this.loadInviteData(inviteId);
  },

  async loadInviteData(inviteId) {
    try {
      // 获取邀请详情
      const invite = await inviteDB.getById(inviteId);

      if (!invite) {
        this.setData({ loading: false, error: '邀请不存在' });
        return;
      }

      // 检查邀请状态
      if (invite.status !== 'pending') {
        const errorMessages = {
          accepted: '邀请已被接受',
          rejected: '邀请已被拒绝',
          expired: '邀请已过期',
          cancelled: '邀请已被取消'
        };
        this.setData({
          loading: false,
          error: errorMessages[invite.status] || '邀请无效'
        });
        return;
      }

      // 检查登录状态
      const userInfo = wx.getStorageSync('userInfo');
      const profile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        // 未登录，跳转到登录页，带上邀请ID
        wx.setStorageSync('pendingInviteId', inviteId);
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      // 检查是否自己邀请自己
      if (invite.inviterId === userInfo.uid) {
        this.setData({ loading: false, error: '不能接受自己的邀请' });
        return;
      }

      // 检查角色匹配
      if (profile && invite.inviterRole === profile.role) {
        this.setData({ loading: false, error: '只能邀请异性伴侣' });
        return;
      }

      // 检查是否有伴侣
      const hasPartner = !!(profile && profile.partnerId);

      // 计算时间信息
      const createdTime = this.formatTimeAgo(invite.createdAt);
      const remainingTime = this.formatRemainingTime(invite.expiresAt);

      this.setData({
        loading: false,
        invite,
        profile,
        hasPartner,
        createdTime,
        remainingTime
      });

    } catch (err) {
      console.error('加载邀请失败:', err);
      this.setData({ loading: false, error: '加载失败，请重试' });
    }
  },

  formatTimeAgo(dateStr) {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now - date;
    const hours = Math.floor(diff / (1000 * 60 * 60));

    if (hours < 1) {
      return '刚刚';
    } else if (hours < 24) {
      return `${hours}小时前`;
    } else {
      return formatDisplayDate(dateStr);
    }
  },

  formatRemainingTime(expiresAt) {
    const now = new Date();
    const expire = new Date(expiresAt);
    const diff = expire - now;

    if (diff <= 0) {
      return '已过期';
    }

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (hours > 0) {
      return `${hours}小时${minutes}分`;
    } else {
      return `${minutes}分钟`;
    }
  },

  async handleAccept() {
    const { invite, hasPartner } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!invite || !userInfo) return;

    // 如果有伴侣，先确认
    if (hasPartner) {
      wx.showModal({
        title: '确认接受',
        content: '接受新邀请将解除与当前伴侣的关系，确定要继续吗？',
        success: async (res) => {
          if (res.confirm) {
            await this.doAccept(invite._id, userInfo.uid);
          }
        }
      });
    } else {
      await this.doAccept(invite._id, userInfo.uid);
    }
  },

  async doAccept(inviteId, userId) {
    try {
      wx.showLoading({ title: '处理中...' });

      // 调用云函数
      const res = await wx.cloud.callFunction({
        name: 'acceptInvite',
        data: { inviteId, userId }
      });

      wx.hideLoading();

      if (res.result && res.result.success) {
        // 更新本地存储的用户档案
        const profile = wx.getStorageSync('userProfile') || {};
        profile.partnerId = await this.getPartnerId(userId);
        wx.setStorageSync('userProfile', profile);

        wx.showToast({ title: '配对成功！', icon: 'success' });

        setTimeout(() => {
          wx.switchTab({ url: '/pages/home/index' });
        }, 1500);
      } else {
        wx.showToast({
          title: res.result.errMsg || '接受失败',
          icon: 'none'
        });
      }
    } catch (err) {
      wx.hideLoading();
      console.error('接受邀请失败:', err);
      wx.showToast({ title: '操作失败，请重试', icon: 'none' });
    }
  },

  async getPartnerId(userId) {
    const user = await userDB.get(userId);
    return user ? user.partnerId : null;
  },

  async handleReject() {
    const { invite } = this.data;

    if (!invite) return;

    wx.showModal({
      title: '确认拒绝',
      content: '确定要拒绝这个邀请吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await inviteDB.reject(invite._id);
            wx.showToast({ title: '已拒绝', icon: 'success' });
            setTimeout(() => {
              wx.switchTab({ url: '/pages/home/index' });
            }, 1500);
          } catch (err) {
            wx.showToast({ title: '操作失败', icon: 'none' });
          }
        }
      }
    });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/index' });
  }
});
```

- [ ] **Step 3: 提交代码**

```bash
git add miniprogram/pages/invite-accept/
git commit -m "feat(pages): add invite-accept page for receiving invitations"
```

---

## Chunk 5: 修改现有页面

### Task 9: 修改 partner 页面添加邀请按钮

**Files:**
- Modify: `miniprogram/pages/partner/index.wxml:78-84`
- Modify: `miniprogram/pages/partner/index.js`

- [ ] **Step 1: 修改 partner 页面模板**

修改 `miniprogram/pages/partner/index.wxml`，在无伴侣的 `empty-state` 中添加邀请按钮：

```xml
<!-- 无伴侣 -->
<block wx:else>
  <view class="empty-state">
    <view class="empty-icon">❤️</view>
    <text class="empty-title">另一半还没有加入挑战哦</text>
    <text class="empty-desc">邀请Ta一起完成100天健康计划吧</text>
    <button class="invite-btn" bindtap="goToInvite">邀请另一半</button>
  </view>
</block>
```

- [ ] **Step 2: 添加邀请按钮样式**

在 `miniprogram/pages/partner/index.wxss` 中添加：

```css
.invite-btn {
  background: linear-gradient(135deg, #f43f5e 0%, #ec4899 100%);
  color: #fff;
  font-size: 28rpx;
  font-weight: bold;
  padding: 24rpx 64rpx;
  border-radius: 16rpx;
  margin-top: 32rpx;
  border: none;
}

.invite-btn::after {
  border: none;
}
```

- [ ] **Step 3: 添加页面跳转方法**

在 `miniprogram/pages/partner/index.js` 的 `Page` 对象中添加方法：

```javascript
goToInvite() {
  wx.navigateTo({ url: '/pages/invite/index' });
}
```

- [ ] **Step 4: 提交代码**

```bash
git add miniprogram/pages/partner/
git commit -m "feat(partner): add invite button for users without partner"
```

---

### Task 10: 修改 setup 页面处理注册后的邀请

**Files:**
- Modify: `miniprogram/pages/setup/index.js:59-93`

- [ ] **Step 1: 修改 handleSubmit 方法**

修改 `miniprogram/pages/setup/index.js` 的 `handleSubmit` 方法：

```javascript
async handleSubmit() {
  const { form, userInfo } = this.data;

  if (!userInfo) {
    wx.showToast({ title: '请先登录', icon: 'none' });
    return;
  }

  if (!form.startWeight || !form.targetWeight) {
    wx.showToast({ title: '请填写体重信息', icon: 'none' });
    return;
  }

  try {
    wx.showLoading({ title: '保存中...' });

    // 保存用户档案
    const profile = await setupUserProfile(userInfo.uid, {
      name: userInfo.name || '匿名用户',
      ...form
    });

    // 保存到本地存储
    wx.setStorageSync('userProfile', profile);

    wx.hideLoading();

    // 检查是否有待处理的邀请
    const pendingInviteId = wx.getStorageSync('pendingInviteId');
    if (pendingInviteId) {
      wx.removeStorageSync('pendingInviteId');
      wx.redirectTo({ url: `/pages/invite-accept/index?inviteId=${pendingInviteId}` });
      return;
    }

    // 跳转到主页
    wx.redirectTo({ url: '/pages/home/index' });
  } catch (err) {
    wx.hideLoading();
    console.error('保存失败:', err);
    wx.showToast({ title: '保存失败', icon: 'none' });
  }
}
```

- [ ] **Step 2: 提交代码**

```bash
git add miniprogram/pages/setup/index.js
git commit -m "feat(setup): handle pending invitation after registration"
```

---

### Task 11: 更新 app.json 注册新页面

**Files:**
- Modify: `miniprogram/app.json:2-11`

- [ ] **Step 1: 添加新页面路由**

修改 `miniprogram/app.json`：

```json
{
  "pages": [
    "pages/login/index",
    "pages/home/index",
    "pages/setup/index",
    "pages/checkin/index",
    "pages/profile/index",
    "pages/partner/index",
    "pages/invite/index",
    "pages/invite-accept/index",
    "pages/index/index",
    "pages/example/index"
  ],
  "window": {
    "backgroundColor": "#F9FAFB",
    "backgroundTextStyle": "light",
    "navigationBarBackgroundColor": "#FFFFFF",
    "navigationBarTitleText": "百日契约",
    "navigationBarTextStyle": "black"
  },
  "sitemapLocation": "sitemap.json",
  "style": "v2",
  "lazyCodeLoading": "requiredComponents"
}
```

- [ ] **Step 2: 提交代码**

```bash
git add miniprogram/app.json
git commit -m "feat(config): register invite and invite-accept pages"
```

---

### Task 11.5: 修改 home 页面添加未配对提示

**Files:**
- Modify: `miniprogram/pages/home/index.js`
- Modify: `miniprogram/pages/home/index.wxml`
- Modify: `miniprogram/pages/home/index.wxss`

- [ ] **Step 1: 在 home 页面 JS 中添加伴侣状态**

在 `miniprogram/pages/home/index.js` 的 `loadUserData` 方法中，添加伴侣状态判断：

```javascript
// 在 setData 中添加 hasPartner 字段
const hasPartner = !!(profile && profile.partnerId);

this.setData({
  // ... 其他数据
  hasPartner
});
```

- [ ] **Step 2: 在 home 页面模板中添加提示**

在 `miniprogram/pages/home/index.wxml` 中，在主要内容区域开头添加未配对提示：

```xml
<!-- 未配对提示 -->
<view wx:if="{{!hasPartner}}" class="invite-tip">
  <text class="tip-text">还没有伴侣？邀请Ta一起挑战吧！</text>
  <navigator url="/pages/invite/index" class="tip-link">去邀请</navigator>
</view>
```

- [ ] **Step 3: 添加提示样式**

在 `miniprogram/pages/home/index.wxss` 中添加：

```css
/* 未配对提示 */
.invite-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%);
  padding: 24rpx 32rpx;
  border-radius: 16rpx;
  margin-bottom: 32rpx;
}

.tip-text {
  font-size: 26rpx;
  color: #9f1239;
}

.tip-link {
  font-size: 26rpx;
  color: #f43f5e;
  font-weight: bold;
}
```

- [ ] **Step 4: 提交代码**

```bash
git add miniprogram/pages/home/
git commit -m "feat(home): add invite tip for users without partner"
```

---

## Chunk 6: 分享图片和最终验证

### Task 12: 添加分享图片占位

**Files:**
- Create: `miniprogram/images/share-invite.png`

- [ ] **Step 1: 创建占位图片说明**

由于无法直接创建图片文件，需要在 `miniprogram/images/` 目录下放置一张 `share-invite.png` 图片（建议尺寸 5:4，如 500x400 像素）。

或者暂时修改分享配置不使用自定义图片（微信会自动截取页面作为分享图）。

- [ ] **Step 2: 提交最终代码**

```bash
git add .
git commit -m "feat: complete invite partner feature implementation"
```

---

## 验证清单

- [ ] 在微信开发者工具中编译项目，确保无语法错误
- [ ] 测试发起邀请流程
- [ ] 测试分享邀请功能
- [ ] 测试接受邀请流程
- [ ] 测试拒绝邀请流程
- [ ] 测试取消邀请流程
- [ ] 测试邀请过期处理
- [ ] 测试新用户注册后接受邀请流程
- [ ] 测试已有伴侣时的冲突处理
- [ ] 部署云函数到云端

---

## 部署步骤

1. 在微信开发者工具中，右键点击 `cloudfunctions/acceptInvite` 文件夹
2. 选择「上传并部署：云端安装依赖」
3. 等待部署完成
4. 在云开发控制台创建 `invitations` 集合（或通过代码自动创建）