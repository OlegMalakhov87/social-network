const { Op } = require('sequelize');

const { Friend } = require('../../db/models');
const { createError } = require('./createError');

/**
 * Формирует условия видимости медиафайлов в библиотеке.
 * Учитывает дружбу с автором и блокировки в обоих направлениях.
 *
 * @param {Object} params - Параметры проверки
 * @param {number} params.currentUserId - Текущий пользователь
 * @param {number} params.profileUserId - Владелец библиотеки
 * @returns {Promise<Object>} Условие where для Music или Video
 */
const getLibraryMediaWhere = async ({ currentUserId, profileUserId }) => {
  const relationships = await Friend.findAll({
    where: {
      [Op.or]: [{ userId: currentUserId }, { friendId: currentUserId }],
      status: {
        [Op.in]: ['accepted', 'blocked'],
      },
    },
    attributes: ['userId', 'friendId', 'status'],
    raw: true,
  });

  const blockedIds = new Set();
  const friendIds = new Set();

  for (const relation of relationships) {
    const otherId =
      relation.userId === currentUserId ? relation.friendId : relation.userId;

    if (relation.status === 'blocked') {
      blockedIds.add(otherId);
    } else {
      friendIds.add(otherId);
    }
  }

  // Доступ к библиотеке заблокированного пользователя запрещён.
  if (currentUserId !== profileUserId && blockedIds.has(profileUserId)) {
    throw createError('Пользователь не найден', 404, 'USER_NOT_FOUND');
  }

  const allowedPrivateAuthorIds = [
    currentUserId,
    ...[...friendIds].filter((id) => !blockedIds.has(id)),
  ];

  const where = {
    [Op.or]: [
      { isPublic: true },
      {
        uploadedBy: {
          [Op.in]: allowedPrivateAuthorIds,
        },
      },
    ],
  };

  if (blockedIds.size > 0) {
    where.uploadedBy = {
      [Op.notIn]: [...blockedIds],
    };
  }

  return where;
};

module.exports = { getLibraryMediaWhere };
