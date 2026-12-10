import { z } from 'zod';

export const ballEventSchema = z.object({
  id: z.string().uuid(),
  type: z.enum([
    'run',
    'wide',
    'noball',
    'bye',
    'legbye',
    'wicket',
    'penalty',
    'overthrow',
    'undo',
    'retire',
  ]),
  payload: z.object({
    runs: z.number().int().min(0).max(6),
    batterId: z.string().min(1),
    bowlerId: z.string().min(1),
    dismissal: z.string().optional(),
    replacementId: z.string().optional(),
  }).strict(),
}).strict();

export const eventsRequestSchema = z.object({
  events: z.array(ballEventSchema).min(1).max(100),
}).strict();
