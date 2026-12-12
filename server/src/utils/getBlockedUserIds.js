const { Op } = require('sequelize');

const { Friend } = require('../../db/models');

/**
 * Возвращает ID пользователей, между которыми и текущим
 * пользователем существует блокировка в любом направлении.
 *
 * @param {number} currentUserId - ID текущего пользователя
 * @returns {Promise<number[]>} ID заблокированных пользователей
 */
const getBlockedUserIds = async (currentUserId) => {
  if (!Number.isSafeInteger(currentUserId) || currentUserId <= 0) {
    return [];
  }

  const relationships = await Friend.findAll({
    where: {
      status: 'blocked',
      [Op.or]: [{ userId: currentUserId }, { friendId: currentUserId }],
    },
    attributes: ['userId', 'friendId'],
    raw: true,
  });

  return [
    ...new Set(
      relationships.map((relation) =>
        relation.userId === currentUserId ? relation.friendId : relation.userId
      )
    ),
  ];
};

module.exports = { getBlockedUserIds };
