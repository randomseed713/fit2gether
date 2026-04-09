// 评分结果弹窗组件
Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    score: {
      type: Object,
      value: {
        total: 0,
        estimatedIntake: 0,
        estimatedBurn: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        comment: '',
        suggestions: ''
      }
    }
  },

  data: {
    scoreLevel: 'blue',
    scoreLevelText: '良好'
  },

  observers: {
    'score.total': function(total) {
      let level = 'blue';
      let text = '良好';

      if (total >= 90) {
        level = 'green';
        text = '优秀';
      } else if (total >= 80) {
        level = 'blue';
        text = '良好';
      } else if (total >= 60) {
        level = 'yellow';
        text = '一般';
      } else {
        level = 'red';
        text = '需改进';
      }

      this.setData({ scoreLevel: level, scoreLevelText: text });
    }
  },

  methods: {
    onClose() {
      this.triggerEvent('close');
    }
  }
});