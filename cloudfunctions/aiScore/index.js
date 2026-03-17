/**
 * AI 评分云函数
 * 调用阿里云 DashScope Kimi API 对打卡数据进行评分
 */

// 简单的 HTTP 请求方法
function httpRequest(url, options) {
  return new Promise((resolve, reject) => {
    const https = require('https');
    const urlObj = new URL(url);

    const req = https.request({
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: options.headers || {}
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ statusCode: res.statusCode, body: data });
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

exports.main = async (event, context) => {
  const { checkinData, userProfile } = event;

  console.log('收到评分请求:', JSON.stringify({ checkinData, userProfile }));

  if (!checkinData || !userProfile) {
    return {
      success: false,
      error: '缺少必要参数'
    };
  }

  try {
    // 判断目标类型
    const goalType = userProfile.targetWeight < userProfile.startWeight ? '减脂' : '增重';
    const gender = userProfile.role === 'girl' ? '女' : '男';

    // 构建打卡数据描述
    const breakfastStatus = checkinData.breakfast?.completed ? '已完成' : '未完成';
    const breakfastFood = checkinData.breakfast?.food || '未记录';
    const lunchStatus = checkinData.lunch?.completed ? '已完成' : '未完成';
    const lunchFood = checkinData.lunch?.food || '未记录';
    const dinnerStatus = checkinData.dinner?.completed ? '已完成' : '未完成';
    const dinnerFood = checkinData.dinner?.food || '未记录';
    const exerciseStatus = checkinData.exercise ? '已完成' : '未完成';
    const exerciseDetail = checkinData.exerciseDetail || '无';
    const exerciseDuration = checkinData.exerciseDuration || 0;

    // 构建体重相关信息（用户没填体重时不显示）
    const weightInfo = checkinData.weight ? `- 体重：${checkinData.weight} 斤` : '';
    const lastWeightInfo = userProfile.lastWeight ? `- 上次体重：${userProfile.lastWeight} 斤` : '';

    // 构建 prompt
    const prompt = `你是一位专业的健康顾问，根据用户今日打卡数据进行评分。

用户信息：
- 目标：${goalType}
- 性别：${gender}
- 起始体重：${userProfile.startWeight} 斤
- 目标体重：${userProfile.targetWeight} 斤
${lastWeightInfo}

今日打卡数据：
${weightInfo}
- 饮水量：${checkinData.water} ml
- 早餐：${breakfastStatus}，${breakfastFood}
- 午餐：${lunchStatus}，${lunchFood}
- 晚餐：${dinnerStatus}，${dinnerFood}
- 运动：${exerciseStatus}，${exerciseDetail}，${exerciseDuration}分钟
- 饱腹指数：${checkinData.satiety}/10

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【详细评分标准】总分 100 分
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

一、饮食完成度和热量（50分）

【减脂目标 - 女性】
• 热量 1000-1400 大卡 → 50分
• 热量 1400-1600 大卡 → 42分
• 热量 <1000 大卡 → 25分（过低）
• 热量 >1600 大卡 → 25分
• 未记录饮食 → 0分

【减脂目标 - 男性】
• 热量 1200-1500 大卡 → 50分
• 热量 1500-1800 大卡 → 42分
• 热量 <1200 大卡 → 25分（过低）
• 热量 >1800 大卡 → 25分
• 未记录饮食 → 0分

【增重目标 - 女性】
• 三餐全部完成 + 热量 ≥2200 大卡 → 50分
• 三餐全部完成 + 热量 1800-2200 大卡 → 42分
• 三餐全部完成 + 热量 <1800 大卡 → 30分
• 缺一餐 → 扣15分
• 缺两餐 → 扣30分

【增重目标 - 男性】
• 三餐全部完成 + 热量 ≥2500 大卡 → 50分
• 三餐全部完成 + 热量 2000-2500 大卡 → 42分
• 三餐全部完成 + 热量 <2000 大卡 → 30分
• 缺一餐 → 扣15分
• 缺两餐 → 扣30分

二、运动情况和热量消耗（25分）

【减脂目标】
• 消耗 ≥300 大卡 → 25分
• 消耗 200-300 大卡 → 20分
• 消耗 100-200 大卡 → 15分
• 消耗 <100 大卡 → 8分
• 未运动 → 0分

【增重目标】
• 消耗 150-300 大卡 → 25分（适度运动最佳）
• 消耗 <150 大卡 → 22分
• 消耗 300-500 大卡 → 15分
• 消耗 ≥500 大卡 → 8分（消耗过多）
• 未运动 → 18分

三、饱腹指数（25分）

【减脂目标】（适度饥饿为佳）
• 指数 3-4 → 25分（轻微饥饿，控制得当）
• 指数 5-6 → 20分（适中）
• 指数 0-2 → 15分（过度饥饿，有反弹风险）
• 指数 7-8 → 10分
• 指数 9-10 → 5分

【增重目标】（高饱腹为佳）
• 指数 8-10 → 25分
• 指数 6-7 → 20分
• 指数 5 → 15分
• 指数 3-4 → 10分
• 指数 0-2 → 5分

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【健康风险提示】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

以下情况必须在建议中明确提醒：
• 热量 <1000 大卡：热量摄入过低，可能影响健康和代谢，建议适当增加营养摄入
• 饱腹指数 0-2：过度饥饿状态，可能导致暴饮暴食反弹，建议适当加餐
${checkinData.weight ? `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【体重变化趋势】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

体重变化不计入评分，但需在建议中体现：
• 减脂目标：体重下降 → 肯定成效；体重上升 → 鼓励继续坚持
• 增重目标：体重上升 → 肯定成效；体重下降 → 鼓励继续坚持
• 已达目标体重 → 恭喜并建议维持
` : ''}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

请根据上述标准进行评分，并以JSON格式返回：
{
  "total": 分数（整数，0-100）,
  "estimatedIntake": 估算摄入热量（大卡，整数）,
  "estimatedBurn": 估算消耗热量（大卡，整数）,
  "comment": "简短评语（2-3句话）",
  "suggestions": "具体建议（如有健康风险必须提醒）"
}

注意：只返回JSON，不要返回其他内容。`;

    const apiKey = process.env.DASHSCOPE_API_KEY || 'sk-a70fcedd33cb4504b8375d999ac49a5c';
    console.log('API Key 前几位:', apiKey.substring(0, 10));

    // 调用阿里云 DashScope API
    const response = await httpRequest('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'kimi-k2.5',
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    });

    console.log('API 响应状态:', response.statusCode);
    console.log('API 响应内容:', response.body.substring(0, 500));

    const result = JSON.parse(response.body);
    const responseText = result.choices?.[0]?.message?.content || '';
    console.log('模型返回内容:', responseText);

    // 解析返回结果
    let scoreResult;
    try {
      // 尝试提取 JSON（处理 markdown 代码块）
      let jsonStr = responseText;

      // 移除 markdown 代码块标记
      if (jsonStr.includes('```json')) {
        jsonStr = jsonStr.replace(/```json\s*/g, '').replace(/```\s*/g, '');
      } else if (jsonStr.includes('```')) {
        jsonStr = jsonStr.replace(/```\s*/g, '');
      }

      // 提取 JSON 对象
      const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        scoreResult = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('无法解析 JSON');
      }
    } catch (parseError) {
      console.error('解析返回失败:', responseText);
      return {
        success: false,
        error: '评分解析失败',
        rawResponse: responseText
      };
    }

    console.log('评分结果:', JSON.stringify(scoreResult));

    return {
      success: true,
      score: {
        total: Math.min(100, Math.max(0, scoreResult.total || 0)),
        estimatedIntake: scoreResult.estimatedIntake || 0,
        estimatedBurn: scoreResult.estimatedBurn || 0,
        comment: scoreResult.comment || '',
        suggestions: scoreResult.suggestions || ''
      }
    };

  } catch (err) {
    console.error('AI 评分失败:', err);
    return {
      success: false,
      error: err.message || '评分服务异常'
    };
  }
};