const { Op } = require('sequelize');

const { Post, Music, Video, News, Friend } = require('../../db/models');
const { createError } = require('./createError');

/**
 * Имя поля-владельца для каждой сущности.
 */
const OWNER_FIELD = {
  Post: 'userId',
  News: 'uploadedBy',
  Video: 'uploadedBy',
  Music: 'uploadedBy',
};

const VISIBLE_MODELS = {
  Post,
  Music,
  Video,
  News,
};

/**
 * Проверяет доступ пользователя к сущности.
 *
 * Посты, видео и треки доступны владельцу, всем пользователям
 * при isPublic=true или друзьям владельца.
 *
 * Новости не имеют поля isPublic и доступны авторизованным
 * пользователям согласно существующим правилам API.
 *
 * @param {import('sequelize').ModelStatic} model - Модель Sequelize
 * @param {'Post'|'News'|'Video'|'Music'} dbType - Тип сущности
 * @param {number} entityId - Идентификатор сущности
 * @param {number} currentUserId - Идентификатор пользователя
 * @returns {Promise<Object>} Найденная сущность.
 */
const assertEntityVisible = async (model, dbType, entityId, currentUserId) => {
  const ownerField = OWNER_FIELD[dbType];

  if (!ownerField) {
    throw createError(
      'Неподдерживаемый тип сущности',
      400,
      'INVALID_TARGET_TYPE'
    );
  }

  // У News нет поля isPublic, поэтому выбираем только существующие поля.
  const attributes =
    dbType === 'News' ? ['id', ownerField] : ['id', ownerField, 'isPublic'];

  const entity = await model.findByPk(entityId, {
    attributes,
  });

  if (!entity) {
    throw createError('Сущность не найдена', 404, 'ENTITY_NOT_FOUND');
  }

  const ownerId = entity[ownerField];

  // Владелец имеет доступ к собственной сущности.
  if (ownerId === currentUserId) {
    return entity;
  }

  const relationships = await Friend.findAll({
    where: {
      [Op.or]: [
        { userId: currentUserId, friendId: ownerId },
        { userId: ownerId, friendId: currentUserId },
      ],
    },
    attributes: ['status'],
  });

  // Блокировка имеет приоритет над публичностью и дружбой.
  const isBlocked = relationships.some(
    (relation) => relation.status === 'blocked'
  );

  if (isBlocked) {
    throw createError('Сущность не найдена', 404, 'ENTITY_NOT_FOUND');
  }

  const isAccepted = relationships.some(
    (relation) => relation.status === 'accepted'
  );

  // Новости по-прежнему доступны авторизованным пользователям,
  // если между пользователями нет блокировки.
  if (dbType === 'News' || entity.isPublic === true || isAccepted) {
    return entity;
  }

  throw createError('Сущность не найдена', 404, 'ENTITY_NOT_FOUND');
};

module.exports = { assertEntityVisible, VISIBLE_MODELS };
