const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

/**
 * 解除伴侣关系云函数
 * 使用事务保证数据一致性
 */
exports.main = async (event, context) => {
  const { userId, partnerId } = event;

  if (!userId || !partnerId) {
    return { success: false, errMsg: '参数错误' };
  }

  try {
    const result = await db.runTransaction(async transaction => {
      // 1. 获取双方用户信息
      const userRes = await transaction.collection('users').where({
        uid: userId
      }).get();

      const partnerRes = await transaction.collection('users').where({
        uid: partnerId
      }).get();

      const user = userRes.data[0];
      const partner = partnerRes.data[0];

      if (!user) {
        throw new Error('用户不存在');
      }

      // 2. 解除双方的伴侣关系
      // 解除当前用户的伴侣关系
      await transaction.collection('users').where({
        uid: userId
      }).update({
        data: {
          partnerId: _.remove(),
          pairedAt: _.remove()
        }
      });

      // 如果伴侣存在，也解除其关系
      if (partner) {
        await transaction.collection('users').where({
          uid: partnerId
        }).update({
          data: {
            partnerId: _.remove(),
            pairedAt: _.remove()
          }
        });
      }

      return { success: true };
    });

    return result;
  } catch (err) {
    console.error('解除伴侣关系失败:', err);
    return {
      success: false,
      errMsg: err.message || '解除伴侣关系失败'
    };
  }
};