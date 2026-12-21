import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import {
  handleWebSocketSessionRevoked,
  refreshWebSocketAccess,
  selectToken,
} from '../../entities/auth';
import {
  publishChatCleared,
  publishMessageHidden,
  publishMessagesRead,
  publishMessageUpdated,
  publishNewMessage,
} from '../../entities/dialog';
import { WS_URL } from '../../shared/config';
import { publishRealtimeReady } from '../../shared/lib';

const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 10000;
const MAX_BACKOFF_STEP = 4;

/**
 * Поддерживает соединение WebSocket авторизованной вкладки.
 *
 * Переподключает соединение при ошибке, обновляет маркер доступа JWT
 * при истечении и завершает сессию, когда её отзывает сервер.
 *
 * @returns {null} Пустая отрисовка.
 */
export function AppWebSocket() {
  const dispatch = useDispatch();
  const token = useSelector(selectToken);

  useEffect(() => {
    if (!token) return;

    let socket = null;
    let reconnectTimer = null;
    let backoffStep = 0;
    let stopped = false;

    const connect = () => {
      if (stopped) return;

      const ws = new WebSocket(WS_URL);
      socket = ws;

      ws.onopen = () => {
        if (stopped) return;

        ws.send(
          JSON.stringify({
            type: 'auth',
            token,
          })
        );
      };

      /**
       * Обрабатывает сообщение WebSocket.
       *
       * @param {MessageEvent} event - Событие сообщения
       * @returns {void}
       */
      ws.onmessage = (event) => {
        if (stopped) return;

        try {
          const message = JSON.parse(event.data);

          switch (message.type) {
            case 'authSuccess':
              backoffStep = 0;

              // После авторизации сверяет HTTP-данные с состоянием сервера.
              publishRealtimeReady();
              break;

            case 'new_message':
              if (message.data) {
                publishNewMessage(message.data);
              }
              break;

            case 'messages_read':
              if (message.data) {
                publishMessagesRead(message.data);
              }
              break;

            case 'message_updated':
              if (
                Number.isSafeInteger(message.data?.id) &&
                message.data.id > 0 &&
                Number.isSafeInteger(message.data.senderId) &&
                message.data.senderId > 0 &&
                Number.isSafeInteger(message.data.receiverId) &&
                message.data.receiverId > 0 &&
                typeof message.data.content === 'string' &&
                typeof message.data.isEdited === 'boolean' &&
                typeof message.data.createdAt === 'string' &&
                typeof message.data.updatedAt === 'string'
              ) {
                publishMessageUpdated(message.data);
              }
              break;

            case 'message_hidden':
              if (
                Number.isSafeInteger(message.data?.messageId) &&
                message.data.messageId > 0
              ) {
                publishMessageHidden(message.data);
              }
              break;

            case 'chat_cleared':
              if (
                Number.isSafeInteger(message.data?.partnerId) &&
                message.data.partnerId > 0
              ) {
                publishChatCleared(message.data);
              }
              break;

            default:
              break;
          }
        } catch (error) {
          console.error('Ошибка обработки WebSocket-события:', error);
        }
      };

      ws.onerror = () => {
        if (!stopped) {
          console.error('Ошибка WebSocket-соединения');
        }
      };

      /**
       * Обрабатывает закрытие соединения.
       *
       * @param {CloseEvent} event - Событие закрытия
       * @returns {void}
       */
      ws.onclose = (event) => {
        if (stopped) return;

        // Истекает маркер доступа JWT.
        if (event.code === 4002) {
          dispatch(refreshWebSocketAccess()).catch((error) => {
            console.error('Ошибка обновления авторизации WebSocket:', error);
          });

          return;
        }

        // Отзывает сервер текущую сессию.
        if (event.code === 4003) {
          dispatch(handleWebSocketSessionRevoked(token));
          return;
        }

        // Пропускает переподключение при неисправимой ошибке.
        if (event.code === 4001 || event.code === 4004) {
          return;
        }

        // Увеличивает задержку, не прекращая попытки подключения.
        backoffStep = Math.min(backoffStep + 1, MAX_BACKOFF_STEP);

        const delay =
          Math.min(
            RECONNECT_BASE_DELAY_MS * 2 ** backoffStep,
            RECONNECT_MAX_DELAY_MS
          ) +
          Math.random() * RECONNECT_BASE_DELAY_MS;

        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, delay);
      };
    };

    connect();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [token, dispatch]);

  return null;
}
