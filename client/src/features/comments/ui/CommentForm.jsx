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
import { IconButton, Input } from '../../../shared/ui';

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
    rules: (values) => ({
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

  return (
    <form onSubmit={form.submit}>
      <Input
        multiline={true}
        {...form.register('text')}
        placeholder="Что вы думаете по этому поводу?"
        rows={1}
        disabled={form.isSubmitting}
        rightIcon={
          <IconButton
            icon="➤"
            size="lg"
            variant="ghost"
            type="submit"
            disabled={form.isSubmitting}
            ariaLabel="Отправить комментарий"
          />
        }
      />
    </form>
  );
};
