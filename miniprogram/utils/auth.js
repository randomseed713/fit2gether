/**
 * 认证模块
 * 使用微信云开发认证
 */

const { userDB } = require('./db');

/**
 * 获取当前用户信息
 */
function getCurrentUser() {
  return new Promise((resolve, reject) => {
    wx.getStorageSync('userInfo');
    const userInfo = wx.getStorageSync('userInfo');
    if (userInfo) {
      resolve(userInfo);
    } else {
      resolve(null);
    }
  });
}

/**
 * 微信登录
 */
async function wxLogin() {
  return new Promise((resolve, reject) => {
    wx.getUserProfile({
      desc: '用于完善用户资料',
      success: async (res) => {
        const userInfo = res.userInfo;
        // 获取 openid
        wx.cloud.callFunction({
          name: 'getOpenId',
          success: (openIdRes) => {
            const openid = openIdRes.result.openid;
            const userData = {
              uid: openid,
              name: userInfo.nickName,
              avatar: userInfo.avatarUrl
            };
            wx.setStorageSync('userInfo', userData);
            resolve(userData);
          },
          fail: (err) => {
            // 如果云函数调用失败，使用临时 uid
            const tempUid = 'user_' + Date.now();
            const userData = {
              uid: tempUid,
              name: userInfo.nickName,
              avatar: userInfo.avatarUrl
            };
            wx.setStorageSync('userInfo', userData);
            resolve(userData);
          }
        });
      },
      fail: (err) => {
        reject(err);
      }
    });
  });
}

/**
 * 检查用户是否已初始化档案
 */
async function checkUserProfile(userId) {
  const profile = await userDB.get(userId);
  return profile;
}

/**
 * 设置用户档案
 */
async function setupUserProfile(userId, profileData) {
  const existingProfile = await userDB.get(userId);

  const profile = {
    uid: userId,
    name: profileData.name || '匿名用户',
    role: profileData.role,
    startWeight: profileData.startWeight,
    targetWeight: profileData.targetWeight,
    wish: profileData.wish || ''
  };

  if (existingProfile) {
    await userDB.update(userId, profile);
  } else {
    await userDB.create(profile);
  }

  return profile;
}

/**
 * 退出登录
 */
function logout() {
  wx.removeStorageSync('userInfo');
  wx.removeStorageSync('userProfile');
}

module.exports = {
  getCurrentUser,
  wxLogin,
  checkUserProfile,
  setupUserProfile,
  logout
};