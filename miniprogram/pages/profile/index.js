// pages/profile/index.js
const { checkinDB, formatDate, formatDisplayDate, userDB } = require('../../utils/db');
const { getWeightProgress, getAverageWater, getExerciseDays } = require('../../utils/util');

Page({
  data: {
    profile: null,
    checkins: [],
    allCheckins: [],
    currentWeight: 0,
    weightProgress: 0,
    avgWater: 0,
    exerciseDays: 0,
    checkedDates: [],
    selectedDate: formatDate(new Date()),
    selectedDateDisplay: '',
    selectedCheckin: null,
    chartData: [],
    satietyChartData: [],
    chartYear: new Date().getFullYear(),
    chartMonth: new Date().getMonth() + 1,
    meals: [
      { key: 'breakfast', label: '早餐', shortLabel: '早' },
      { key: 'lunch', label: '午餐', shortLabel: '午' },
      { key: 'dinner', label: '晚餐', shortLabel: '晚' }
    ],
    showScoreModal: false,
    scoreResult: {
      total: 0,
      estimatedIntake: 0,
      estimatedBurn: 0,
      comment: '',
      suggestions: ''
    },
    showEditModal: false,
    editForm: {
      startWeight: '',
      targetWeight: '',
      wish: ''
    }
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
      const profile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      if (!profile) {
        wx.redirectTo({ url: '/pages/setup/index' });
        return;
      }

      // 获取所有打卡记录
      const allCheckins = await checkinDB.getAll(userInfo.uid);
      // 获取最近30天用于统计
      const checkins = allCheckins.slice(0, 30);

      // 计算当前体重
      const currentWeight = checkins[0]?.weight || profile.startWeight;

      // 计算进度
      const weightProgress = getWeightProgress(
        profile.startWeight,
        profile.targetWeight,
        currentWeight
      );

      // 计算统计数据
      const avgWater = getAverageWater(checkins);
      const exerciseDays = getExerciseDays(checkins);

      // 获取已打卡日期（包含分数信息）- 使用全部打卡数据，支持日历月份切换
      const checkedDates = allCheckins.map(c => ({
        date: c.date,
        score: c.score?.total || null
      }));

      // 获取今日打卡
      const today = formatDate(new Date());
      const todayCheckin = checkins.find(c => c.date === today);

      this.setData({
        profile,
        checkins,
        allCheckins,
        currentWeight: currentWeight.toFixed(1),
        weightProgress: weightProgress.toFixed(1),
        avgWater,
        exerciseDays,
        checkedDates,
        selectedDate: today,
        selectedDateDisplay: formatDisplayDate(today),
        selectedCheckin: todayCheckin
      });

      // 绘制折线图
      this.drawCharts();
    } catch (err) {
      console.error('加载数据失败:', err);
    }
  },

  drawCharts() {
    const { allCheckins, profile, chartYear, chartMonth } = this.data;
    // 根据选中的年月过滤数据
    const chartData = this.generateChartData(allCheckins, chartYear, chartMonth);
    const satietyChartData = this.generateSatietyChartData(allCheckins, chartYear, chartMonth);

    this.setData({ chartData, satietyChartData });

    setTimeout(() => {
      this.drawWeightChart(chartData, profile.role);
      this.drawSatietyChart(satietyChartData);
    }, 100);
  },

  onMonthChange(e) {
    const { year, month } = e.detail;
    this.setData({ chartYear: year, chartMonth: month }, () => {
      this.drawCharts();
    });
  },

  drawWeightChart(data, role) {
    const query = wx.createSelectorQuery().in(this);
    query.select('#weightChart')
      .fields({ node: true, size: true })
      .exec((res) => {
        console.log('weightChart res:', res);
        if (!res[0] || !res[0].node) {
          console.log('weightChart canvas not found');
          return;
        }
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
        const validData = data.filter(d => d.me);
        console.log('weightChart validData:', validData.length);
        if (validData.length < 1) {
          ctx.fillStyle = '#9ca3af';
          ctx.font = '14px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('暂无数据', width / 2, height / 2);
          return;
        }

        // 计算范围
        const weights = validData.map(d => parseFloat(d.me));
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
          const y = d.me ? padding + chartHeight - ((parseFloat(d.me) - minWeight) / range) * chartHeight : null;
          return { x, y, value: d.me, date: d.shortDate };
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
        console.log('satietyChart res:', res);
        if (!res[0] || !res[0].node) {
          console.log('satietyChart canvas not found');
          return;
        }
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
          return { x, y, value: d.satiety, date: d.shortDate };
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

  generateChartData(allCheckins, year, month) {
    // 按年月过滤数据
    const monthCheckins = allCheckins.filter(c => {
      const d = new Date(c.date);
      return d.getFullYear() === year && d.getMonth() + 1 === month;
    }).reverse();

    // 计算体重范围
    const weights = monthCheckins.map(c => c.weight).filter(w => w);
    if (weights.length === 0) return [];
    const minWeight = Math.min(...weights) - 1;
    const maxWeight = Math.max(...weights) + 1;
    const rangeWeight = maxWeight - minWeight || 1;

    return monthCheckins.map(c => {
      const date = new Date(c.date);
      return {
        date: c.date,
        shortDate: `${date.getMonth() + 1}/${date.getDate()}`,
        me: c.weight ? c.weight.toFixed(1) : null,
        meHeight: c.weight ? ((c.weight - minWeight) / rangeWeight) * 80 + 20 : 0
      };
    });
  },

  generateSatietyChartData(allCheckins, year, month) {
    // 按年月过滤数据
    const monthCheckins = allCheckins.filter(c => {
      const d = new Date(c.date);
      return d.getFullYear() === year && d.getMonth() + 1 === month;
    }).reverse();

    return monthCheckins.map(c => {
      const date = new Date(c.date);
      const satiety = c.satiety || 0;
      return {
        date: c.date,
        shortDate: `${date.getMonth() + 1}/${date.getDate()}`,
        satiety: satiety,
        height: satiety ? satiety * 8 + 20 : 10
      };
    });
  },

  onCalendarSelect(e) {
    const { date } = e.detail;
    // 从全部打卡记录中查找，支持任意月份的选择
    const checkin = this.data.allCheckins.find(c => c.date === date);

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
  },

  // 打开编辑弹窗
  openEditModal() {
    const { profile } = this.data;
    this.setData({
      showEditModal: true,
      editForm: {
        startWeight: profile.startWeight || '',
        targetWeight: profile.targetWeight || '',
        wish: profile.wish || ''
      }
    });
  },

  // 关闭编辑弹窗
  closeEditModal() {
    this.setData({ showEditModal: false });
  },

  // 输入初始体重
  onStartWeightInput(e) {
    this.setData({
      'editForm.startWeight': e.detail.value
    });
  },

  // 输入目标体重
  onTargetWeightInput(e) {
    this.setData({
      'editForm.targetWeight': e.detail.value
    });
  },

  // 输入心愿
  onWishInput(e) {
    this.setData({
      'editForm.wish': e.detail.value
    });
  },

  // 保存编辑
  async saveEdit() {
    const { editForm, profile } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!userInfo) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }

    const startWeight = parseFloat(editForm.startWeight);
    const targetWeight = parseFloat(editForm.targetWeight);
    if (!startWeight || isNaN(startWeight)) {
      wx.showToast({ title: '请输入有效的初始体重', icon: 'none' });
      return;
    }
    if (!targetWeight || isNaN(targetWeight)) {
      wx.showToast({ title: '请输入有效的目标体重', icon: 'none' });
      return;
    }

    try {
      wx.showLoading({ title: '保存中...' });

      // 更新本地存储（先保存本地，确保用户体验）
      const updatedProfile = {
        ...profile,
        startWeight,
        targetWeight,
        wish: editForm.wish || ''
      };
      wx.setStorageSync('userProfile', updatedProfile);

      // 尝试更新数据库
      try {
        await userDB.update(userInfo.uid, {
          startWeight,
          targetWeight,
          wish: editForm.wish || ''
        });
      } catch (dbErr) {
        console.error('数据库更新失败，但本地已保存:', dbErr);
        // 数据库更新失败，但本地已保存，不影响用户体验
      }

      // 重新计算进度
      const weightProgress = getWeightProgress(
        startWeight,
        targetWeight,
        parseFloat(this.data.currentWeight)
      );

      this.setData({
        profile: updatedProfile,
        weightProgress: weightProgress.toFixed(1),
        showEditModal: false
      });

      wx.hideLoading();
      wx.showToast({ title: '保存成功', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      console.error('保存失败:', err);
      const errMsg = err.errMsg || err.message || '保存失败';
      wx.showToast({ title: errMsg, icon: 'none', duration: 3000 });
    }
  }
});