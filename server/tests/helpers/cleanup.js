/**
 * Удаляет записи в заданном порядке и продолжает очистку,
 * если удаление одной из них завершилось ошибкой.
 *
 * @param {Array<import('sequelize').Model|null|undefined>} records - Записи в порядке удаления
 * @returns {Promise<void>}
 */
const destroyRecords = async (records) => {
  let cleanupError;

  for (const record of records) {
    if (!record) continue;

    try {
      await record.destroy();
    } catch (error) {
      cleanupError ??= error;
    }
  }

  if (cleanupError) throw cleanupError;
};

/**
 * Удаляет строки по идентификаторам. Пустой список не отправляет запрос.
 *
 * @param {import('sequelize').ModelStatic} model - Модель Sequelize
 * @param {Array<number|string>|number|string|null|undefined} ids - Идентификаторы строк
 * @returns {Promise<void>}
 */
const destroyByIds = async (model, ids) => {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(
    (id) => id !== undefined && id !== null
  );

  if (list.length === 0) return;

  await model.destroy({ where: { id: list } });
};

/**
 * Выполняет шаги очистки и не прерывает остальные, если один шаг завершился ошибкой.
 *
 * @param {Array<() => Promise<void>|void>} steps - Шаги очистки
 * @returns {Promise<void>}
 */
const runCleanup = async (steps) => {
  let cleanupError;

  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      cleanupError ??= error;
    }
  }

  if (cleanupError) throw cleanupError;
};

module.exports = {
  destroyRecords,
  destroyByIds,
  runCleanup,
};
