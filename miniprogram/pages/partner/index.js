// pages/partner/index.js
const { userDB, checkinDB, formatDate, formatDisplayDate } = require('../../utils/db');
const { getWeightProgress, getAverageWater, getExerciseDays } = require('../../utils/util');

Page({
  data: {
    profile: null,
    partnerProfile: null,
    partnerCheckins: [],
    allPartnerCheckins: [],
    partnerCurrentWeight: 0,
    partnerWeightProgress: 0,
    partnerAvgWater: 0,
    partnerExerciseDays: 0,
    todayCheckin: {
      water: 0,
      exercise: false,
      breakfast: { completed: false, food: '' },
      lunch: { completed: false, food: '' },
      dinner: { completed: false, food: '' },
      satiety: 0
    },
    todayScore: null,
    showRules: false,
    showChangePartnerModal: false,
    showScoreModal: false,
    scoreResult: {
      total: 0,
      estimatedIntake: 0,
      estimatedBurn: 0,
      comment: '',
      suggestions: ''
    },
    daysPassed: 1,
    checkedDates: [],
    selectedDate: formatDate(new Date()),
    selectedDateDisplay: '',
    selectedCheckin: null,
    weightTrend: [],
    chartYear: new Date().getFullYear(),
    chartMonth: new Date().getMonth() + 1,
    meals: [
      { key: 'breakfast', label: '早餐', shortLabel: '早' },
      { key: 'lunch', label: '午餐', shortLabel: '午' },
      { key: 'dinner', label: '晚餐', shortLabel: '晚' }
    ]
  },

  onLoad() {
    this.loadUserData();
  },

  onShow() {
    this.loadUserData();
  },

  async loadUserData() {
    try {
      const userInfo = wx.getStorageSync('userInfo');
      const localProfile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      if (!localProfile) {
        wx.redirectTo({ url: '/pages/setup/index' });
        return;
      }

      // 从云端获取最新的用户档案
      const cloudProfile = await userDB.get(userInfo.uid);
      let profile = cloudProfile || localProfile;

      // 如果云端数据与本地不同，更新本地存储
      if (cloudProfile && JSON.stringify(cloudProfile.partnerId) !== JSON.stringify(localProfile.partnerId)) {
        wx.setStorageSync('userProfile', cloudProfile);
        profile = cloudProfile;
      }

      // 通过 partnerId 获取伴侣档案
      let partnerProfile = null;
      if (profile.partnerId) {
        partnerProfile = await userDB.get(profile.partnerId);
      }

      // 如果伴侣不存在或没有 partnerId，确保清除本地缓存的 partnerId
      if (!partnerProfile && localProfile.partnerId) {
        const updatedProfile = { ...profile };
        delete updatedProfile.partnerId;
        wx.setStorageSync('userProfile', updatedProfile);
        profile = updatedProfile;
      }

      let partnerCheckins = [];
      let partnerCurrentWeight = 0;
      let partnerWeightProgress = 0;
      let partnerAvgWater = 0;
      let partnerExerciseDays = 0;
      let todayCheckin = {
        water: 0,
        exercise: false,
        breakfast: { completed: false, food: '' },
        lunch: { completed: false, food: '' },
        dinner: { completed: false, food: '' },
        satiety: 0
      };
      let todayScore = null;
      let daysPassed = 1;
      let checkedDates = [];
      let selectedCheckin = null;
      let allPartnerCheckins = [];

      if (partnerProfile) {
        // 获取伴侣打卡记录
        partnerCheckins = await checkinDB.getAll(partnerProfile.uid, 7);

        // 处理显示日期
        partnerCheckins = partnerCheckins.map(c => ({
          ...c,
          displayDate: formatDisplayDate(c.date)
        }));

        // 计算伴侣当前体重
        partnerCurrentWeight = partnerCheckins[0]?.weight || partnerProfile.startWeight;

        // 计算伴侣进度
        partnerWeightProgress = getWeightProgress(
          partnerProfile.startWeight,
          partnerProfile.targetWeight,
          partnerCurrentWeight
        );

        // 计算伴侣统计数据
        partnerAvgWater = getAverageWater(partnerCheckins);
        partnerExerciseDays = getExerciseDays(partnerCheckins);

        // 获取伴侣今日打卡
        const today = formatDate(new Date());
        todayCheckin = await checkinDB.getByDate(partnerProfile.uid, today) || {
          water: 0,
          exercise: false,
          breakfast: { completed: false, food: '' },
          lunch: { completed: false, food: '' },
          dinner: { completed: false, food: '' },
          satiety: 0
        };
        todayScore = todayCheckin.score || null;

        // 获取所有打卡记录用于日历
        allPartnerCheckins = await checkinDB.getAll(partnerProfile.uid);
        if (allPartnerCheckins.length > 0) {
          const firstDate = allPartnerCheckins[allPartnerCheckins.length - 1].date;
          const diffMs = new Date(today) - new Date(firstDate);
          daysPassed = Math.max(1, Math.min(100, Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1));
        }

        // 获取已打卡日期（包含分数信息）
        checkedDates = allPartnerCheckins.map(c => ({
          date: c.date,
          score: c.score?.total || null
        }));

        // 设置选中日期的打卡详情
        selectedCheckin = allPartnerCheckins.find(c => c.date === today);
      }

      this.setData({
        profile,
        partnerProfile,
        partnerCheckins,
        allPartnerCheckins,
        partnerCurrentWeight: partnerCurrentWeight.toFixed(1),
        partnerWeightProgress: partnerWeightProgress.toFixed(1),
        partnerAvgWater,
        partnerExerciseDays,
        todayCheckin,
        todayScore,
        daysPassed,
        checkedDates,
        selectedDate: formatDate(new Date()),
        selectedDateDisplay: formatDisplayDate(formatDate(new Date())),
        selectedCheckin
      });

      // 计算趋势数据
      this.calculateTrend();
      this.drawCharts();
    } catch (err) {
      console.error('加载数据失败:', err);
    }
  },

  calculateTrend() {
    const { allPartnerCheckins, chartYear, chartMonth } = this.data;
    if (!allPartnerCheckins || allPartnerCheckins.length === 0) {
      this.setData({ weightTrend: [], satietyTrend: [] });
      return;
    }

    // 按年月过滤数据
    const monthCheckins = allPartnerCheckins.filter(c => {
      const d = new Date(c.date);
      return d.getFullYear() === chartYear && d.getMonth() + 1 === chartMonth;
    }).reverse();

    if (monthCheckins.length === 0) {
      this.setData({ weightTrend: [], satietyTrend: [] });
      return;
    }

    const weightTrend = monthCheckins.map(c => {
      const date = new Date(c.date);
      const day = `${date.getMonth() + 1}/${date.getDate()}`;
      return {
        date: c.date,
        day,
        weight: c.weight,
        satiety: c.satiety || 0
      };
    });

    this.setData({ weightTrend });
  },

  onMonthChange(e) {
    const { year, month } = e.detail;
    this.setData({ chartYear: year, chartMonth: month }, () => {
      this.calculateTrend();
      this.drawCharts();
    });
  },

  drawCharts() {
    const { weightTrend, partnerProfile } = this.data;
    if (!weightTrend || weightTrend.length === 0) return;

    setTimeout(() => {
      this.drawWeightChart(weightTrend, partnerProfile?.role);
      this.drawSatietyChart(weightTrend);
    }, 100);
  },

  drawWeightChart(data, role) {
    const query = wx.createSelectorQuery().in(this);
    query.select('#weightChart')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res[0] || !res[0].node) return;
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = wx.getSystemInfoSync().pixelRatio;
        canvas.width = res[0].width * dpr;
        canvas.height = res[0].height * dpr;
        ctx.scale(dpr, dpr);

        const width = res[0].width;
        const height = res[0].height;
        const padding = 30;
        const chartWidth = width - padding * 2;
        const chartHeight = height - padding * 2;

        // 获取有效数据
        const validData = data.filter(d => d.weight);
        if (validData.length < 1) {
          ctx.fillStyle = '#9ca3af';
          ctx.font = '14px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('暂无数据', width / 2, height / 2);
          return;
        }

        // 计算范围
        const weights = validData.map(d => parseFloat(d.weight));
        const minWeight = Math.min(...weights) - 1;
        const maxWeight = Math.max(...weights) + 1;
        const range = maxWeight - minWeight || 1;

        // 颜色
        const lineColor = role === 'girl' ? '#f43f5e' : '#0ea5e9';
        const fillColor = role === 'girl' ? 'rgba(244, 63, 94, 0.1)' : 'rgba(14, 165, 233, 0.1)';

        // 绘制网格线
        ctx.strokeStyle = '#f3f4f6';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
          const y = padding + (chartHeight / 4) * i;
          ctx.beginPath();
          ctx.moveTo(padding, y);
          ctx.lineTo(width - padding, y);
          ctx.stroke();
        }

        // 计算点位置
        const pointCount = Math.max(1, data.length - 1);
        const points = data.map((d, i) => {
          const x = padding + (chartWidth / pointCount) * i;
          const y = d.weight ? padding + chartHeight - ((parseFloat(d.weight) - minWeight) / range) * chartHeight : null;
          return { x, y, value: d.weight ? d.weight.toFixed(1) : null, date: d.day };
        });

        // 绘制填充区域
        ctx.beginPath();
        const validPoints = points.filter(p => p.y !== null);
        if (validPoints.length > 0) {
          ctx.moveTo(validPoints[0].x, height - padding);
          validPoints.forEach(p => ctx.lineTo(p.x, p.y));
          ctx.lineTo(validPoints[validPoints.length - 1].x, height - padding);
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }

        // 绘制折线
        if (validPoints.length > 1) {
          ctx.beginPath();
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.moveTo(validPoints[0].x, validPoints[0].y);
          validPoints.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
          ctx.stroke();
        }

        // 绘制点和标签
        validPoints.forEach((p, index) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = lineColor;
          ctx.fill();

          // 只显示部分标签避免重叠
          if (validPoints.length <= 7 || index % Math.ceil(validPoints.length / 7) === 0) {
            ctx.fillStyle = '#374151';
            ctx.font = 'bold 10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(p.value, p.x, p.y - 10);
          }
        });

        // 绘制日期标签
        ctx.fillStyle = '#9ca3af';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        points.forEach((p, index) => {
          if (points.length <= 7 || index % Math.ceil(points.length / 7) === 0) {
            ctx.fillText(p.date, p.x, height - 8);
          }
        });
      });
  },

  drawSatietyChart(data) {
    const query = wx.createSelectorQuery().in(this);
    query.select('#satietyChart')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res[0] || !res[0].node) return;
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = wx.getSystemInfoSync().pixelRatio;
        canvas.width = res[0].width * dpr;
        canvas.height = res[0].height * dpr;
        ctx.scale(dpr, dpr);

        const width = res[0].width;
        const height = res[0].height;
        const padding = 30;
        const chartWidth = width - padding * 2;
        const chartHeight = height - padding * 2;

        // 饱腹感范围0-10
        const maxSatiety = 10;

        // 颜色
        const lineColor = '#f97316';
        const fillColor = 'rgba(249, 115, 22, 0.1)';

        // 绘制网格线
        ctx.strokeStyle = '#f3f4f6';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 5; i++) {
          const y = padding + (chartHeight / 5) * i;
          ctx.beginPath();
          ctx.moveTo(padding, y);
          ctx.lineTo(width - padding, y);
          ctx.stroke();

          // Y轴标签
          ctx.fillStyle = '#9ca3af';
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText((10 - i * 2).toString(), padding - 6, y + 3);
        }

        // 计算点位置
        const pointCount = Math.max(1, data.length - 1);
        const points = data.map((d, i) => {
          const x = padding + (chartWidth / pointCount) * i;
          const y = padding + chartHeight - (d.satiety / maxSatiety) * chartHeight;
          return { x, y, value: d.satiety, date: d.day };
        });

        // 绘制填充区域
        ctx.beginPath();
        ctx.moveTo(points[0].x, height - padding);
        points.forEach(p => ctx.lineTo(p.x, p.y));
        ctx.lineTo(points[points.length - 1].x, height - padding);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();

        // 绘制折线
        if (points.length > 1) {
          ctx.beginPath();
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.moveTo(points[0].x, points[0].y);
          points.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
          ctx.stroke();
        }

        // 绘制点和标签
        points.forEach((p, index) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = lineColor;
          ctx.fill();

          // 只显示部分标签避免重叠
          if (points.length <= 7 || index % Math.ceil(points.length / 7) === 0) {
            ctx.fillStyle = '#374151';
            ctx.font = 'bold 10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(p.value.toString(), p.x, p.y - 10);
          }
        });

        // 绘制日期标签
        ctx.fillStyle = '#9ca3af';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        points.forEach((p, index) => {
          if (points.length <= 7 || index % Math.ceil(points.length / 7) === 0) {
            ctx.fillText(p.date, p.x, height - 8);
          }
        });
      });
  },

  goToInvite() {
    wx.navigateTo({ url: '/pages/invite/index' });
  },

  goToAcceptInvite() {
    wx.navigateTo({ url: '/pages/invite-accept/index' });
  },

  showChangePartnerModal() {
    this.setData({ showChangePartnerModal: true });
  },

  hideChangePartnerModal() {
    this.setData({ showChangePartnerModal: false });
  },

  async handleRemovePartner() {
    const { profile, partnerProfile } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!profile || !partnerProfile || !userInfo) return;

    try {
      wx.showLoading({ title: '处理中...' });

      // 调用云函数解除伴侣关系
      const res = await wx.cloud.callFunction({
        name: 'removePartner',
        data: {
          userId: userInfo.uid,
          partnerId: partnerProfile.uid
        }
      });

      wx.hideLoading();

      if (res.result && res.result.success) {
        // 更新本地存储
        const updatedProfile = { ...profile };
        delete updatedProfile.partnerId;
        wx.setStorageSync('userProfile', updatedProfile);

        wx.showToast({ title: '已解除关系', icon: 'success' });

        this.setData({ showChangePartnerModal: false });

        // 刷新页面
        setTimeout(() => {
          this.loadUserData();
        }, 500);
      } else {
        wx.showToast({ title: res.result?.errMsg || '操作失败', icon: 'none' });
      }
    } catch (err) {
      wx.hideLoading();
      console.error('解除关系失败:', err);
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },

  toggleRules() {
    this.setData({
      showRules: !this.data.showRules
    });
  },

  onCalendarSelect(e) {
    const { date } = e.detail;
    const allCheckins = this.data.allPartnerCheckins;
    const checkin = allCheckins.find(c => c.date === date);

    this.setData({
      selectedDate: date,
      selectedDateDisplay: formatDisplayDate(date),
      selectedCheckin: checkin
    });

    // 如果有评分，显示评分弹窗
    if (checkin && checkin.score) {
      this.setData({
        scoreResult: checkin.score,
        showScoreModal: true
      });
    }
  },

  closeScoreModal() {
    this.setData({ showScoreModal: false });
  }
});