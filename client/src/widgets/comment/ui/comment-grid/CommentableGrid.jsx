import { CommentsSection } from '../comments-section/CommentsSection';

import styles from './CommentableGrid.module.css';

/**
 * Отображает сетку элементов с панелью комментариев.
 *
 * @param {Object} props - Свойства компонента
 * @param {Array<Object>} [props.items=[]] - Элементы сетки
 * @param {Object|null} props.commentTarget - Открытая цель комментариев
 * @param {Function} props.onToggleComments - Переключает комментарии
 * @param {Function} props.onCloseComments - Закрывает комментарии
 * @param {Object} props.currentUser - Текущий пользователь
 * @param {Function} props.onCommentChange - Обновляет число комментариев
 * @param {Function} props.renderItem - Отрисовка элемента сетки
 * @returns {JSX.Element} Сетка с панелью комментариев
 */
export const CommentableGrid = ({
  items = [],
  commentTarget,
  onToggleComments,
  onCloseComments,
  currentUser,
  onCommentChange,
  renderItem,
}) => {
  const commentsCount = items.find(
    (item) => item.id === commentTarget?.id
  )?.commentsCount;

  return (
    <div className={styles.grid}>
      {items.map((item) => (
        <div key={item.id}>
          {renderItem({
            item,
            onToggleComments,
          })}
        </div>
      ))}

      <CommentsSection
        isOpen={Boolean(commentTarget)}
        targetType={commentTarget?.type}
        targetId={commentTarget?.id}
        commentsCount={commentsCount}
        currentUser={currentUser}
        onChange={onCommentChange}
        onClose={onCloseComments}
      />
    </div>
  );
};
