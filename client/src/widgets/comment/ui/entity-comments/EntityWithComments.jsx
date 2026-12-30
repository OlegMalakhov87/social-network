import { CommentsSection } from '../comments-section/CommentsSection';

/**
 * Отображает сущность вместе с панелью комментариев.
 *
 * @param {Object} props - Свойства компонента
 * @param {Object} props.entity - Комментируемая сущность
 * @param {string} props.targetType - Тип сущности
 * @param {Function} props.renderEntity - Отрисовка сущности
 * @param {boolean} props.isOpen - Признак открытой панели
 * @param {Function} props.onClose - Закрывает панель
 * @param {Object} props.currentUser - Текущий пользователь
 * @param {Function} props.onCommentChange - Обновляет число комментариев
 * @returns {JSX.Element} Сущность и панель комментариев
 */
export const EntityWithComments = ({
  entity,
  targetType,
  isOpen,
  onClose,
  currentUser,
  onCommentChange,
  renderEntity,
}) => {
  return (
    <div>
      {renderEntity(entity)}

      <CommentsSection
        isOpen={isOpen}
        targetType={targetType}
        targetId={entity.id}
        commentsCount={entity.commentsCount}
        currentUser={currentUser}
        onChange={onCommentChange}
        onClose={onClose}
      />
    </div>
  );
};
