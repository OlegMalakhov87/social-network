import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import {
  useDialogs,
  useDialogsActions,
  useMessages,
} from '../../../features/dialogs';
import { useShareEntity } from '../../../features/shared-entities';
import { useOnline, useProfile } from '../../../features/users';
import { useNotify } from '../../../shared/hooks';
import { getApiErrorDisplay } from '../../../shared/lib';
import {
  ErrorBoundary,
  PageLayout,
  SearchField,
  SectionCard,
} from '../../../shared/ui';
import { classNames } from '../../../shared/utils';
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
  const notify = useNotify();
  const parsedUserId = Number(userParam);

  const partnerId =
    userParam && Number.isSafeInteger(parsedUserId) && parsedUserId > 0
      ? parsedUserId
      : null;

  // Читает общую сущность из sessionStorage.
  const { getSharedEntity, clearSharedEntity } = useShareEntity({});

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

  const showMobileDialogs = partnerId === null;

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
    clearSharedEntity
  );

  const onlineMap = useOnline(selectedUser?.id);
  const partnerOnline = onlineMap.get(selectedUser?.id) ?? false;

  const { currentTrack, playTrack, togglePlay } = useAudioPlayer();

  /**
   * Отправляет выбранную сущность после открытия диалога.
   * При отказе показывает сообщение сервера и сбрасывает
   * незавершённую пересылку.
   */
  useEffect(() => {
    if (!selectedUser?.id) return;

    void sendSharedEntity(selectedUser.id).catch((error) => {
      // Не повторяет автоматически неудачную пересылку при следующем выборе собеседника.
      clearSharedEntity();

      notify.error(getApiErrorDisplay(error, 'Не удалось переслать сообщение'));
    });
  }, [selectedUser?.id, sendSharedEntity, clearSharedEntity, notify]);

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
          title: entity.title,
          artist: entity.artist,
          audioUrl: entity.audioUrl ?? entity.mediaUrl,
          coverUrl: entity.coverUrl ?? null,
          duration: entity.duration,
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

  const handleCloseVideo = useCallback(() => setMessageVideo(null), []);

  return (
    <ErrorBoundary>
      <PageLayout title="Сообщения">
        <div className={style.page}>
          <SectionCard
            className={classNames(
              style.dialogsCol,
              showMobileDialogs && style.mobileVisible
            )}
          >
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

          <SectionCard
            className={classNames(
              style.chatCol,
              !showMobileDialogs && style.mobileVisible
            )}
          >
            <ChatGrid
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
              onToggleLike={toggleLike}
              onBack={handleBack}
              onPlayMedia={handlePlayMedia}
              markAsRead={handleMarkAsRead}
              onClearChat={clearChat}
              partnerOnline={partnerOnline}
            />
          </SectionCard>
        </div>

        {messageVideo && (
          <VideoPlayer video={messageVideo} onClose={handleCloseVideo} />
        )}
      </PageLayout>
    </ErrorBoundary>
  );
};
