/**
 * 数据库操作模块
 * 使用微信云开发数据库
 *
 * 注意：使用懒加载模式，确保 wx.cloud.init() 先执行
 */

// 懒加载的数据库实例
let dbInstance = null;
let commandInstance = null;

/**
 * 获取数据库实例（懒加载）
 * 确保 wx.cloud.init() 已经执行
 */
function getDb() {
  if (!dbInstance) {
    dbInstance = wx.cloud.database();
    commandInstance = dbInstance.command;
  }
  return dbInstance;
}

/**
 * 获取数据库命令对象
 */
function getCommand() {
  if (!commandInstance) {
    getDb();
  }
  return commandInstance;
}

// 数据集合名称
const COLLECTIONS = {
  USERS: 'users',
  CHECKINS: 'checkins',
  INVITATIONS: 'invitations'
};

// 集合是否已初始化
let collectionsInitialized = false;

/**
 * 检查并初始化数据库集合
 * 通过云函数创建集合
 */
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
    // 如果云函数不存在或失败，返回 false
    return false;
  }
}

/**
 * 检查集合是否存在
 */
async function checkCollectionExists(collectionName) {
  const db = getDb();
  try {
    await db.collection(collectionName).limit(1).get();
    return true;
  } catch (err) {
    if (err.errCode === -502005) {
      return false;
    }
    throw err;
  }
}

/**
 * 用户相关操作
 */
const userDB = {
  /**
   * 创建用户档案
   */
  async create(profile) {
    const db = getDb();
    return await db.collection(COLLECTIONS.USERS).add({
      data: {
        ...profile,
        createdAt: db.serverDate()
      }
    });
  },

  /**
   * 获取用户档案
   */
  async get(userId) {
    const db = getDb();
    try {
      const res = await db.collection(COLLECTIONS.USERS).where({
        uid: userId
      }).get();
      return res.data[0] || null;
    } catch (err) {
      if (err.errCode === -502005) {
        // 集合不存在，返回 null
        return null;
      }
      throw err;
    }
  },

  /**
   * 更新用户档案
   */
  async update(userId, data) {
    const db = getDb();
    const user = await this.get(userId);
    if (user) {
      return await db.collection(COLLECTIONS.USERS).doc(user._id).update({
        data
      });
    }
    return null;
  },

  /**
   * 获取伴侣档案
   */
  async getPartner(myRole) {
    const db = getDb();
    try {
      const partnerRole = myRole === 'boy' ? 'girl' : 'boy';
      const res = await db.collection(COLLECTIONS.USERS).where({
        role: partnerRole
      }).get();
      return res.data[0] || null;
    } catch (err) {
      if (err.errCode === -502005) {
        return null;
      }
      throw err;
    }
  }
};

/**
 * 打卡记录相关操作
 */
const checkinDB = {
  /**
   * 创建打卡记录
   */
  async create(checkin) {
    const db = getDb();
    return await db.collection(COLLECTIONS.CHECKINS).add({
      data: {
        ...checkin,
        createdAt: db.serverDate()
      }
    });
  },

  /**
   * 更新打卡记录
   */
  async update(checkinId, data) {
    const db = getDb();
    return await db.collection(COLLECTIONS.CHECKINS).doc(checkinId).update({
      data
    });
  },

  /**
   * 获取用户某天的打卡记录
   */
  async getByDate(userId, date) {
    const db = getDb();
    try {
      const res = await db.collection(COLLECTIONS.CHECKINS).where({
        userId,
        date
      }).get();
      return res.data[0] || null;
    } catch (err) {
      if (err.errCode === -502005) {
        return null;
      }
      throw err;
    }
  },

  /**
   * 获取用户所有打卡记录
   */
  async getAll(userId, limit = 30) {
    const db = getDb();
    try {
      const res = await db.collection(COLLECTIONS.CHECKINS)
        .where({ userId })
        .orderBy('date', 'desc')
        .limit(limit)
        .get();
      return res.data;
    } catch (err) {
      if (err.errCode === -502005) {
        return [];
      }
      throw err;
    }
  },

  /**
   * 获取用户最近N天的打卡记录
   */
  async getRecent(userId, days = 7) {
    const db = getDb();
    const _ = getCommand();
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - days);
    const startDateStr = formatDate(startDate);

    try {
      const res = await db.collection(COLLECTIONS.CHECKINS).where({
        userId,
        date: _.gte(startDateStr)
      }).orderBy('date', 'desc').get();
      return res.data;
    } catch (err) {
      if (err.errCode === -502005) {
        return [];
      }
      throw err;
    }
  },

  /**
   * 保存打卡记录（创建或更新）
   */
  async save(checkin) {
    const existing = await this.getByDate(checkin.userId, checkin.date);
    if (existing) {
      return await this.update(existing._id, checkin);
    } else {
      return await this.create(checkin);
    }
  },

  /**
   * 根据日期更新打卡记录
   */
  async updateByDate(userId, date, data) {
    const existing = await this.getByDate(userId, date);
    if (existing) {
      return await this.update(existing._id, data);
    }
    return null;
  }
};

/**
 * 邀请相关操作
 */
const inviteDB = {
  /**
   * 创建邀请
   * @param {Object} user - 用户对象 { id, name, avatar, role }
   */
  async create(user) {
    const db = getDb();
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
    const db = getDb();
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
    const db = getDb();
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
    const db = getDb();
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
    const db = getDb();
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
    const db = getDb();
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

/**
 * 日期格式化工具
 */
function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(dateStr) {
  const date = new Date(dateStr);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${month}月${day}日`;
}

function getDaysDiff(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const diffTime = Math.abs(end - start);
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
}

/**
 * 获取当月日历数据
 */
function getCalendarDays(year, month) {
  const days = [];
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startDayOfWeek = firstDay.getDay();
  const totalDays = lastDay.getDate();

  // 填充前面的空白
  for (let i = 0; i < startDayOfWeek; i++) {
    days.push(null);
  }

  // 填充日期
  for (let i = 1; i <= totalDays; i++) {
    const date = new Date(year, month, i);
    days.push({
      day: i,
      date: formatDate(date),
      isToday: formatDate(new Date()) === formatDate(date)
    });
  }

  return days;
}

module.exports = {
  getDb,
  getCommand,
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