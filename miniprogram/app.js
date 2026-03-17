// app.js
const { initCollections } = require('./utils/db');

App({
  onLaunch: function () {
    this.globalData = {
      // env 参数说明：
      // env 参数决定接下来小程序发起的云开发调用（wx.cloud.xxx）会请求到哪个云环境的资源
      // 此处请填入环境 ID, 环境 ID 可在微信开发者工具右上顶部工具栏点击云开发按钮打开获取
      env: "cloudbase-8goartzw32fc1934",
    };

    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }

    // 初始化数据库集合
    initCollections().then(success => {
      if (success) {
        console.log('数据库集合初始化成功');
      } else {
        console.warn('数据库集合初始化失败，将在使用时重试');
      }
    });

    // 检查登录状态
    this.checkLoginStatus();
  },

  checkLoginStatus() {
    const userInfo = wx.getStorageSync('userInfo');
    const userProfile = wx.getStorageSync('userProfile');

    this.globalData.isLoggedIn = !!userInfo;
    this.globalData.userProfile = userProfile;
  },

  globalData: {
    isLoggedIn: false,
    userInfo: null,
    userProfile: null,
    env: null
  }
});