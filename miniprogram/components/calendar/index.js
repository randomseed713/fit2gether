// components/calendar/index.js
const { formatDate, getCalendarDays } = require('../../utils/db');

// 根据分数获取颜色类名
function getScoreColorClass(score) {
  if (score === null || score === undefined) return '';
  if (score >= 90) return 'score-green';
  if (score >= 80) return 'score-blue';
  if (score >= 60) return 'score-yellow';
  return 'score-red';
}

Component({
  properties: {
    // 已打卡的日期列表，支持带分数
    // 格式: [{ date: '2024-01-01', score: 85 }] 或 ['2024-01-01', '2024-01-02']
    checkedDates: {
      type: Array,
      value: []
    },
    // 选中的日期
    selectedDate: {
      type: String,
      value: ''
    }
  },

  data: {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    weekDays: ['日', '一', '二', '三', '四', '五', '六'],
    days: []
  },

  lifetimes: {
    attached() {
      this.generateCalendar();
    }
  },

  observers: {
    'checkedDates': function(checkedDates) {
      this.generateCalendar();
    }
  },

  methods: {
    generateCalendar() {
      const { year, month } = this.data;
      const today = formatDate(new Date());
      const checkedDates = this.properties.checkedDates;

      // 构建日期到分数的映射
      const scoreMap = new Map();
      checkedDates.forEach(item => {
        if (typeof item === 'string') {
          scoreMap.set(item, null);
        } else if (item && item.date) {
          scoreMap.set(item.date, item.score || null);
        }
      });

      const days = getCalendarDays(year, month - 1).map(day => {
        if (day === null) {
          return { isNull: true };
        }

        const score = scoreMap.get(day.date);
        const isChecked = scoreMap.has(day.date);
        const scoreColorClass = getScoreColorClass(score);

        return {
          ...day,
          isChecked,
          isSelected: this.properties.selectedDate === day.date,
          score,
          scoreColorClass
        };
      });

      this.setData({ days });
    },

    onDayTap(e) {
      const item = e.currentTarget.dataset.item;
      if (item && !item.isNull) {
        this.triggerEvent('select', { date: item.date, item });
      }
    },

    // 切换到上个月
    prevMonth() {
      let { year, month } = this.data;
      month--;
      if (month < 1) {
        month = 12;
        year--;
      }
      this.setData({ year, month }, () => {
        this.generateCalendar();
        this.triggerEvent('monthChange', { year, month });
      });
    },

    // 切换到下个月
    nextMonth() {
      let { year, month } = this.data;
      month++;
      if (month > 12) {
        month = 1;
        year++;
      }
      this.setData({ year, month }, () => {
        this.generateCalendar();
        this.triggerEvent('monthChange', { year, month });
      });
    }
  }
});