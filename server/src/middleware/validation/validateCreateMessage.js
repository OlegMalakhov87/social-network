const { body } = require('express-validator');

const { validateErrors } = require('../../utils/validateErrors');

/**
 * Проверяет поля нового сообщения.
 */

const validateCreateMessage = [
  body('receiverId')
    .notEmpty()
    .withMessage('ID получателя обязателен')
    .isInt({ min: 1 })
    .withMessage('ID получателя должен быть числом больше 0')
    .toInt(),

  body('content')
    .notEmpty()
    .withMessage('Сообщение не может быть пустым')
    .isString()
    .withMessage('Сообщение должно быть строкой')
    .trim()
    .isLength({ min: 1, max: 2000 })
    .withMessage('Сообщение от 1 до 2000 символов'),

  body('clientRequestId')
    .optional()
    .isUUID('4')
    .withMessage('Идентификатор запроса должен быть UUID версии 4'),

  validateErrors('Ошибка отправки сообщения'),
];

module.exports = { validateCreateMessage };
