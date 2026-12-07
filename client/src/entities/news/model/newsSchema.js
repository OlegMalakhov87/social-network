import { z } from 'zod';

import { CommentSchema } from '../../comment';
import { LikeSchema } from '../../like';
import { UserSchema } from '../../user';

/**
 * Описывает новость.
 */
export const NewsSchema = z.object({
  id: z.number(),
  uploadedBy: z.number(),
  title: z.string(),
  text: z.string(),
  category: z.string(),
  type: z.enum(['text', 'image', 'video']),
  source: z.string().nullish(),
  newsUrl: z.string().nullish(),
  previewUrl: z.string().nullish(),
  thumbnailUrl: z.string().nullish(),
  viewsCount: z.number().default(0),
  isEdited: z.boolean().default(false),
  publishedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),

  uploader: UserSchema.pick({
    id: true,
    name: true,
    avatarUrl: true,
  }).optional(),

  likes: z.array(LikeSchema.pick({ id: true, userId: true })).optional(),
  likesCount: z.number().optional(),
  isLiked: z.boolean().optional(),

  comments: z.array(CommentSchema.pick({ id: true, userId: true })).optional(),
  commentsCount: z.number().optional(),
});

/**
 * Описывает список новостей.
 */
export const NewsListSchema = z.array(NewsSchema);
