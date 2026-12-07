import { useState } from 'react';

import { getMessageActions } from '..';
import {
  Button,
  ButtonGroup,
  ConfirmDialog,
  EntityActions,
  Text,
  TextArea,
} from '../../../shared/ui';
import { classNames, formatDate } from '../../../shared/utils';
import {
  SharedEntityCard,
  getSharedEntityTypeLabel,
} from '../../shared-entity';

import style from './Message.module.css';

/**
 * Отображает карточку сообщения.
 *
 * @param {Object} props - Свойства компонента.
 * @param {Object} props.message - Сообщение.
 * @param {boolean} props.isOwn - Признак своего сообщения.
 * @param {Function} props.onShareEntity - Обработчик отправки сообщения.
 * @param {Function} [props.onOpenOriginal] - Переход к оригиналу по адресу.
 * @param {Object} props.sharedEntity - Общая сущность.
 * @param {Function} props.onPlayMedia - Обработчик воспроизведения.
 * @param {Function} props.toggleLike - Обработчик лайка.
 * @param {Function} props.onUpdate - Обработчик правки.
 * @param {Function} props.onDelete - Обработчик удаления.
 * @returns {JSX.Element|null} Разметка карточки.
 */
export const Message = ({
  message,
  isOwn,
  onShareEntity,
  onOpenOriginal,
  sharedEntity,
  onPlayMedia,
  toggleLike,
  onUpdate,
  onDelete,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.content);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  if (!message?.id) return null;

  const handleStartEdit = () => {
    setEditText(message.content);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setEditText(message.content);
    setIsEditing(false);
  };

  const handleSaveEdit = () => {
    if (editText.trim() && isEditing) {
      onUpdate?.(message.id, editText.trim());
    }
    handleCancelEdit();
  };

  const actions = getMessageActions({
    message,
    isOwn,
    sharedEntity,
    toggleLike,
    handleStartEdit,
    onDelete: () => setShowDeleteDialog(true),
    onShare: () => onShareEntity?.(message),
  });

  const handleConfirmDelete = () => {
    onDelete?.(message.id);
    setShowDeleteDialog(false);
  };

  return (
    <>
      <div
        data-testid="message-wrapper"
        className={classNames(
          style.messageWrapper,
          isOwn ? style.own : style.other
        )}
      >
        <div
          data-testid="message-bubble"
          className={classNames(
            style.message,
            isOwn ? style.own : style.other,
            sharedEntity && style.sharedMessage
          )}
        >
          {isEditing ? (
            <div className={style.editMode}>
              <TextArea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                autoFocus
                className={style.editInput}
              />
              <ButtonGroup align="end" className={style.editActions}>
                <Button variant="ghost" size="sm" onClick={handleCancelEdit}>
                  Отмена
                </Button>
                <Button
                  size="sm"
                  onClick={handleSaveEdit}
                  disabled={!editText.trim()}
                >
                  Сохранить
                </Button>
              </ButtonGroup>
            </div>
          ) : sharedEntity ? (
            <>
              <span className={style.sharedLabel}>
                ↗ Переслано · {getSharedEntityTypeLabel(sharedEntity)}
              </span>

              <SharedEntityCard
                entity={sharedEntity}
                onPlayMedia={onPlayMedia}
                onOpenOriginal={onOpenOriginal}
              />
            </>
          ) : (
            <Text linkify className={style.messageContent}>
              {message.content}
            </Text>
          )}

          {!isEditing && (
            <div className={style.messageFooter}>
              <div className={style.messageMeta}>
                <span className={style.messageTime}>
                  {message.isEdited && (
                    <span className={style.editedLabel}>изм. </span>
                  )}
                  {formatDate(message.updateDate || message.createDate)}
                </span>

                {isOwn && (
                  <span className={style.messageStatus}>
                    {message.isRead ? '✓✓' : '✓'}
                  </span>
                )}
              </div>

              {actions.length > 0 && (
                <div className={style.messageActions}>
                  <EntityActions actions={actions} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleConfirmDelete}
        title="Удалить сообщение?"
        description="Это действие нельзя отменить."
        confirmText="Удалить"
        cancelText="Отмена"
        confirmVariant="danger"
      />
    </>
  );
};
