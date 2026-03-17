/**
 * 工具函数模块
 */

/**
 * 计算体重进度百分比
 */
function getWeightProgress(startWeight, targetWeight, currentWeight) {
  const total = Math.abs(targetWeight - startWeight);
  if (total === 0) return 0;
  const diff = Math.abs(currentWeight - startWeight);
  return Math.min(100, (diff / total) * 100);
}

/**
 * 获取周几文本
 */
function getWeekDay(dateStr) {
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  const date = new Date(dateStr);
  return days[date.getDay()];
}

/**
 * 格式化时间
 */
function formatTime(date) {
  const hour = date.getHours();
  const minute = date.getMinutes();
  return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
}

/**
 * 获取图表数据
 */
function getChartData(checkins, partnerCheckins) {
  const dateMap = new Map();

  // 处理我的打卡记录
  checkins.forEach(c => {
    if (!dateMap.has(c.date)) {
      dateMap.set(c.date, { date: c.date, me: null, partner: null, meSatiety: null, partnerSatiety: null });
    }
    const item = dateMap.get(c.date);
    item.me = c.weight;
    item.meSatiety = c.satiety;
  });

  // 处理伴侣打卡记录
  partnerCheckins.forEach(c => {
    if (!dateMap.has(c.date)) {
      dateMap.set(c.date, { date: c.date, me: null, partner: null, meSatiety: null, partnerSatiety: null });
    }
    const item = dateMap.get(c.date);
    item.partner = c.weight;
    item.partnerSatiety = c.satiety;
  });

  // 转换为数组并排序
  return Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 计算平均饮水
 */
function getAverageWater(checkins) {
  if (!checkins || checkins.length === 0) return 0;
  const total = checkins.reduce((sum, c) => sum + (c.water || 0), 0);
  return Math.round(total / checkins.length);
}

/**
 * 计算运动天数
 */
function getExerciseDays(checkins) {
  if (!checkins) return 0;
  return checkins.filter(c => c.exercise).length;
}

module.exports = {
  getWeightProgress,
  getWeekDay,
  formatTime,
  getChartData,
  getAverageWater,
  getExerciseDays
};