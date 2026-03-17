// components/tab-bar/index.js
Component({
  properties: {
    activeTab: {
      type: String,
      value: 'home'
    }
  },

  methods: {
    onTabTap(e) {
      const tab = e.currentTarget.dataset.tab;
      this.triggerEvent('change', { tab });

      // 页面跳转
      const pages = {
        home: '/pages/home/index',
        me: '/pages/profile/index',
        partner: '/pages/partner/index'
      };

      if (pages[tab]) {
        wx.redirectTo({
          url: pages[tab]
        });
      }
    }
  }
});