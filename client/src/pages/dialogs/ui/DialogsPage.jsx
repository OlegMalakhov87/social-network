import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import {
  useDialogs,
  useDialogsActions,
  useMessages,
} from '../../../features/dialogs';
import { useShareEntity } from '../../../features/shared-entities';
import { useOnline, useProfile } from '../../../features/users';
import { getApiErrorDisplay } from '../../../shared/lib';
import {
  ErrorBoundary,
  PageLayout,
  SearchField,
  SectionCard,
} from '../../../shared/ui';
import { useAudioPlayer } from '../../../widgets/audio-player';
import { ChatGrid, DialogsGrid } from '../../../widgets/dialogs-list';
import { VideoPlayer } from '../../../widgets/video-player';

import style from './DialogsPage.module.css';

/**
 * Отображает страницу диалогов.
 *
 * @returns {JSX.Element} Разметка страницы.
 */
export const DialogsPage = () => {
  const { userId: userParam } = useParams();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [messageVideo, setMessageVideo] = useState(null);
  const [shareUi, setShareUi] = useState({
    retrying: false,
    error: null,
  });
  const parsedUserId = Number(userParam);

  const partnerId =
    userParam && Number.isSafeInteger(parsedUserId) && parsedUserId > 0
      ? parsedUserId
      : null;

  const {
    getSharedEntity,
    getSharedEntityRequestId,
    bindSharedEntityReceiver,
    getSharedEntityReceiverId,
    getSharedEntityStatus,
    setSharedEntityStatus,
    clearSharedEntity,
  } = useShareEntity({});

  const {
    dialogs,
    currentUserId,
    isLoading: dialogsLoading,
    isLoadingMore: dialogsLoadingMore,
    hasMore: dialogsHasMore,
    error: dialogsError,
    loadMore: loadDialogs,
    refetch: refetchDialogs,
  } = useDialogs({ searchQuery });

  const dialogUser =
    dialogs.find((dialog) => dialog.user.id === partnerId)?.user ?? null;

  const {
    user: loadedUser,
    isLoading: userLoading,
    error: userError,
  } = useProfile(partnerId && !dialogUser ? partnerId : null);

  const selectedUser =
    dialogUser ?? (loadedUser?.id === partnerId ? loadedUser : null);

  const {
    messages,
    isLoading: messagesLoading,
    isLoadingMore: messagesLoadingMore,
    hasMore: messagesHasMore,
    error: messagesError,
    loadMore: loadMessages,
    refetch: refetchMessages,
    replaceOptimistic,
    updateMessageInState,
    markAsRead,
    addOptimistic,
    removeOptimistic,
    toggleLike,
  } = useMessages({ partnerId: selectedUser?.id ?? null });

  const {
    sendMessage,
    deleteMessage,
    updateMessage,
    sendSharedEntity,
    clearChat,
  } = useDialogsActions(
    addOptimistic,
    replaceOptimistic,
    removeOptimistic,
    updateMessageInState,
    refetchDialogs,
    refetchMessages,
    getSharedEntity,
    getSharedEntityRequestId,
    bindSharedEntityReceiver,
    getSharedEntityStatus,
    setSharedEntityStatus,
    clearSharedEntity
  );

  const onlineMap = useOnline(selectedUser?.id);
  const partnerOnline = onlineMap.get(selectedUser?.id) ?? false;

  const { currentTrack, playTrack, togglePlay } = useAudioPlayer();

  /**
   * Отправляет выбранный материал после подтверждения получателя.
   * Повторная попытка использует сохранённый идентификатор запроса.
   *
   * @returns {Promise<void>} Завершает попытку отправки
   */
  const handleSendSharedEntity = useCallback(async () => {
    const receiverId = selectedUser?.id;
    const sharedEntity = getSharedEntity();
    const status = getSharedEntityStatus();
    const boundReceiverId = getSharedEntityReceiverId();

    const isInitialSend = status === 'pending' && boundReceiverId === null;

    const isRetry = status === 'failed' && boundReceiverId === receiverId;

    if (
      !receiverId ||
      !sharedEntity ||
      shareUi.retrying ||
      (!isInitialSend && !isRetry)
    ) {
      return;
    }

    setShareUi({ retrying: true, error: null });

    try {
      const sent = await sendSharedEntity(receiverId, {
        retry: isRetry,
      });

      setShareUi({
        retrying: false,
        error: sent ? null : 'Не удалось отправить материал',
      });
    } catch (error) {
      setShareUi({
        retrying: false,
        error: getApiErrorDisplay(error, 'Не удалось переслать материал'),
      });
    }
  }, [
    selectedUser?.id,
    shareUi.retrying,
    getSharedEntity,
    getSharedEntityReceiverId,
    getSharedEntityStatus,
    sendSharedEntity,
  ]);

  /**
   * Отменяет пересылку, если отправка не выполняется.
   *
   * @returns {void}
   */
  const handleCancelSharedEntity = useCallback(() => {
    const receiverId = getSharedEntityReceiverId();

    if (
      shareUi.retrying ||
      getSharedEntityStatus() === 'sending' ||
      (receiverId !== null && receiverId !== selectedUser?.id)
    ) {
      return;
    }

    clearSharedEntity();
    setShareUi({ retrying: false, error: null });
  }, [
    shareUi.retrying,
    selectedUser?.id,
    getSharedEntityReceiverId,
    getSharedEntityStatus,
    clearSharedEntity,
  ]);

  /**
   * Cообщает вызывающему коду, действительно ли успешно выполнилась операция прочтения.
   *
   * @returns {void}
   */
  const handleMarkAsRead = useCallback(async () => {
    const marked = await markAsRead();

    if (marked) {
      await refetchDialogs();
    }
  }, [markAsRead, refetchDialogs]);

  /**
   * Выбирает собеседника и открывает диалог.
   *
   * @param {Object} user - Данные собеседника
   * @returns {void}
   */
  const handleSelect = useCallback(
    (user) => {
      if (!user?.id) return;

      navigate(`/messages/${user.id}`);
      setSearchQuery('');
    },
    [navigate]
  );

  /**
   * Возвращается к списку диалогов.
   *
   * @returns {void}
   */
  const handleBack = useCallback(() => {
    navigate('/messages');
  }, [navigate]);

  /**
   * Запускает пересланный трек или открывает видео.
   *
   * Использует существующие плееры приложения.
   *
   * @param {Object} entity - Пересланная сущность
   * @returns {void}
   */
  const handlePlayMedia = useCallback(
    (entity) => {
      if (!entity) return;

      if (entity.type === 'track') {
        const track = {
          id: entity.id,
          title: entity.title || 'Трек',
          artist: entity.artist || 'Исполнитель',
          audioUrl: entity.audioUrl ?? entity.mediaUrl,
          coverUrl: entity.coverUrl ?? null,
          duration: entity.duration || 0,
        };

        if (!track.audioUrl) return;

        // Повторное нажатие переключает воспроизведение
        // уже выбранного трека.
        if (currentTrack?.id === track.id) {
          togglePlay();
        } else {
          // Один пересланный трек образует очередь из одного элемента.
          playTrack(track);
        }

        return;
      }

      if (entity.mediaType !== 'video' && entity.type !== 'video') {
        return;
      }

      setMessageVideo({
        id: entity.id,
        title: entity.title || 'Видео',
        videoUrl: entity.videoUrl ?? entity.mediaUrl,
        description: entity.text ?? null,
        createdAt: entity.date,
        likesCount: entity.stats?.likesCount ?? 0,
        viewsCount: entity.stats?.viewsCount ?? 0,
        commentsCount: entity.stats?.commentsCount ?? 0,
      });
    },
    [currentTrack?.id, playTrack, togglePlay]
  );

  /**
   * Закрывает видео.
   *
   * @returns {void}
   */
  const handleCloseVideo = useCallback(() => setMessageVideo(null), []);

  const sharedStatus = getSharedEntityStatus();
  const sharedReceiverId = getSharedEntityReceiverId();

  const isSharedPending =
    sharedStatus === 'pending' && sharedReceiverId === null;

  /**
   * Флаг, показывающий, нужно ли отображать панель повторной пересылки.
   *
   * @type {boolean}
   */
  const showSharedRetry = Boolean(
    selectedUser?.id &&
    getSharedEntity() &&
    (isSharedPending ||
      (sharedReceiverId === selectedUser.id &&
        (sharedStatus === 'failed' || shareUi.retrying)))
  );

  return (
    <ErrorBoundary>
      <PageLayout title={partnerId === null ? 'Сообщения' : undefined}>
        <div className={style.page}>
          {partnerId === null ? (
            <SectionCard className={style.dialogsCol}>
              <SearchField
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск диалога..."
              />
              <DialogsGrid
                dialogs={dialogs}
                onSelect={handleSelect}
                selectedUserId={selectedUser?.id}
                isLoading={dialogsLoading}
                isLoadingMore={dialogsLoadingMore}
                error={dialogsError}
                hasMore={dialogsHasMore}
                loadMore={loadDialogs}
                onRetry={refetchDialogs}
              />
            </SectionCard>
          ) : (
            <div className={style.chatCol}>
              <ChatGrid
                key={partnerId}
                messages={messages}
                currentUserId={currentUserId}
                selectedUser={selectedUser}
                isLoadingMessages={messagesLoading}
                isLoadingMore={messagesLoadingMore}
                hasMore={messagesHasMore}
                messagesError={messagesError}
                userError={userError}
                loadMore={loadMessages}
                onRetry={refetchMessages}
                isLoadingUser={userLoading}
                onSendMessage={sendMessage}
                onDeleteMessage={deleteMessage}
                onUpdateMessage={updateMessage}
                isSharedPending={isSharedPending}
                showSharedRetry={showSharedRetry}
                sharedSendError={shareUi.error}
                isRetryingShared={shareUi.retrying}
                onRetryShared={handleSendSharedEntity}
                onCancelShared={handleCancelSharedEntity}
                onToggleLike={toggleLike}
                onBack={handleBack}
                onPlayMedia={handlePlayMedia}
                markAsRead={handleMarkAsRead}
                onClearChat={clearChat}
                partnerOnline={partnerOnline}
              />
            </div>
          )}
        </div>

        {messageVideo && (
          <VideoPlayer video={messageVideo} onClose={handleCloseVideo} />
        )}
      </PageLayout>
    </ErrorBoundary>
  );
};
