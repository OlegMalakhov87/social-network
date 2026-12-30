import {
  isValidCommentLength,
  MAX_COMMENT_LENGTH,
} from '../../../entities/comment';
import { useForm, useNotify } from '../../../shared/hooks';
import {
  custom,
  getApiErrorDisplay,
  minLength,
  required,
} from '../../../shared/lib';
import { IconButton, TextArea } from '../../../shared/ui';

import styles from './CommentForm.module.css';

/**
 * Отображает форму добавления комментария.
 *
 * @param {Object} props - Свойства компонента
 * @param {Function} props.onSubmit - Отправляет комментарий
 * @param {Object} props.currentUser - Текущий пользователь
 * @returns {JSX.Element} Форма комментария
 */
export const CommentForm = ({ onSubmit, currentUser }) => {
  const notify = useNotify();

  const form = useForm({
    initialValues: { text: null, author: currentUser },
    rules: () => ({
      text: [
        required('Напишите комментарий'),
        minLength(1, 'Минимально 1 символ'),
        custom(isValidCommentLength, `Максимум ${MAX_COMMENT_LENGTH} символов`),
      ],
    }),
    onSubmit: async (values) => {
      try {
        await onSubmit?.(values);
        form.reset();
      } catch (error) {
        notify.error(
          getApiErrorDisplay(error, 'Ошибка добавления комментария')
        );
        throw error;
      }
    },
  });

  const handleKeyDown = (event) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();

      if (!form.isSubmitting) {
        form.submit(event);
      }
    }
  };

  return (
    <form onSubmit={form.submit} className={styles.form}>
      <div className={styles.field}>
        <TextArea
          {...form.register('text')}
          className={styles.textarea}
          placeholder="Что вы думаете по этому поводу?"
          rows={1}
          disabled={form.isSubmitting}
          onKeyDown={handleKeyDown}
        />
      </div>

      <IconButton
        icon="➤"
        size="lg"
        variant="ghost"
        type="submit"
        disabled={form.isSubmitting}
        ariaLabel="Отправить комментарий"
      />
    </form>
  );
};
