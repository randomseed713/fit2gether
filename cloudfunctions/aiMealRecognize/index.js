/**
 * AI meal image recognition cloud function
 * Receives a cloud storage fileID, calls DashScope kimi-k2.5 multimodal API
 * to recognize food and estimate calories.
 */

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
  const { fileID } = event;

  if (!fileID) {
    return { success: false, error: 'Missing fileID' };
  }

  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

    const tempUrlResult = await cloud.getTempFileURL({
      fileList: [fileID]
    });

    const fileInfo = tempUrlResult.fileList[0];
    if (fileInfo.status !== 0 || !fileInfo.tempFileURL) {
      return { success: false, error: 'Failed to get temp URL' };
    }

    const imageUrl = fileInfo.tempFileURL;
    console.log('Image temp URL obtained:', imageUrl.substring(0, 80));

    const prompt = `你是一位专业营养师。请识别图片中的食物，估算总热量。
返回 JSON 格式：{"food": "食物名称（多个用顿号分隔）", "calories": 估算总热量（整数，单位大卡）}
只返回 JSON，不要返回其他内容。`;

    const apiKey = process.env.DASHSCOPE_API_KEY || 'sk-a70fcedd33cb4504b8375d999ac49a5c';

    const response = await httpRequest('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'kimi-k2.5',
        messages: [{
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageUrl } },
            { type: 'text', text: prompt }
          ]
        }]
      })
    });

    console.log('API response status:', response.statusCode);

    const result = JSON.parse(response.body);
    const responseText = result.choices?.[0]?.message?.content || '';
    console.log('Model response:', responseText);

    let parsed;
    let jsonStr = responseText;
    if (jsonStr.includes('```json')) {
      jsonStr = jsonStr.replace(/```json\s*/g, '').replace(/```\s*/g, '');
    } else if (jsonStr.includes('```')) {
      jsonStr = jsonStr.replace(/```\s*/g, '');
    }

    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    } else {
      return { success: false, error: 'Failed to parse AI response', rawResponse: responseText };
    }

    return {
      success: true,
      data: {
        food: parsed.food || '',
        calories: parseInt(parsed.calories) || 0
      }
    };

  } catch (err) {
    console.error('AI meal recognition failed:', err);
    return { success: false, error: err.message || 'Recognition service error' };
  }
};
