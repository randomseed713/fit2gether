const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

/**
 * 接受邀请云函数
 * 使用事务保证数据一致性
 */
exports.main = async (event, context) => {
  const { inviteId, userId } = event;

  if (!inviteId || !userId) {
    return { success: false, errMsg: '参数错误' };
  }

  try {
    const result = await db.runTransaction(async transaction => {
      // 1. 获取邀请信息
      const inviteRes = await transaction.collection('invitations').doc(inviteId).get();
      const invite = inviteRes.data;

      if (!invite) {
        throw new Error('邀请不存在');
      }

      // 2. 验证邀请有效性
      if (invite.status !== 'pending') {
        throw new Error('邀请已被处理');
      }

      const now = new Date();
      const expiresAt = new Date(invite.expiresAt);
      if (now > expiresAt) {
        throw new Error('邀请已过期');
      }

      // 3. 不能接受自己的邀请
      if (invite.inviterId === userId) {
        throw new Error('不能接受自己的邀请');
      }

      // 4. 获取双方用户信息
      const inviterRes = await transaction.collection('users').where({
        uid: invite.inviterId
      }).get();

      const inviteeRes = await transaction.collection('users').where({
        uid: userId
      }).get();

      const inviter = inviterRes.data[0];
      const invitee = inviteeRes.data[0];

      if (!inviter || !invitee) {
        throw new Error('用户信息不存在');
      }

      // 5. 检查角色匹配（异性才能配对）
      if (inviter.role === invitee.role) {
        throw new Error('只能邀请异性伴侣');
      }

      // 6. 处理旧伴侣关系
      // 如果邀请者有旧伴侣，解除关系
      if (inviter.partnerId) {
        await transaction.collection('users').where({
          uid: inviter.partnerId
        }).update({
          data: {
            partnerId: _.remove(),
            pairedAt: _.remove()
          }
        });
      }

      // 如果接受者有旧伴侣，解除关系
      if (invitee.partnerId) {
        await transaction.collection('users').where({
          uid: invitee.partnerId
        }).update({
          data: {
            partnerId: _.remove(),
            pairedAt: _.remove()
          }
        });
      }

      // 7. 更新邀请状态
      await transaction.collection('invitations').doc(inviteId).update({
        data: {
          status: 'accepted',
          inviteeId: userId,
          acceptedAt: db.serverDate()
        }
      });

      // 8. 更新双方用户记录
      const pairedAt = db.serverDate();

      await transaction.collection('users').where({
        uid: invite.inviterId
      }).update({
        data: {
          partnerId: userId,
          pairedAt: pairedAt
        }
      });

      await transaction.collection('users').where({
        uid: userId
      }).update({
        data: {
          partnerId: invite.inviterId,
          pairedAt: pairedAt
        }
      });

      return { success: true };
    });

    return result;
  } catch (err) {
    console.error('接受邀请失败:', err);
    return {
      success: false,
      errMsg: err.message || '接受邀请失败'
    };
  }
};
