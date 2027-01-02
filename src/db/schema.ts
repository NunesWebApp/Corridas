/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID
    email: text('email'),
    cpf: text('cpf'), // CPF único (somente dígitos, privado)
    fullName: text('full_name'), // Nome completo (privado)
    birthDate: date('birth_date'), // Data de nascimento YYYY-MM-DD (privado)
    stravaAthleteId: bigint('strava_athlete_id', { mode: 'number' }).unique(),
    name: text('name'), // Nome de exibição público para o Feed
    profilePicture: text('profile_picture'),
    passwordHash: text('password_hash'), // Hash scrypt para cadastro direto no app (nunca exposto)
    mustChangePassword: boolean('must_change_password').default(false).notNull(),
    tempPasswordExpiresAt: timestamp('temp_password_expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_cpf_unique').on(table.cpf)]
);

export const stravaConnections = pgTable('strava_connections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  stravaAthleteId: bigint('strava_athlete_id', { mode: 'number' }).notNull().unique(),
  stravaAthleteName: text('strava_athlete_name'),
  stravaAthleteAvatar: text('strava_athlete_avatar'),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  scope: text('scope'),
  connectedAt: timestamp('connected_at', { withTimezone: true }).defaultNow().notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
});

export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_sessions_expires_at').on(table.expiresAt)]
);

export const shoes = pgTable(
  'shoes',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    brand: text('brand').notNull(),
    model: text('model').notNull(),
    maxKm: real('max_km').default(600).notNull(),
    currentKm: real('current_km').default(0).notNull(),
    category: text('category')
      .$type<'Rodagem' | 'Prova' | 'Trilha' | 'Pista'>()
      .default('Rodagem')
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_shoes_user_active').on(table.userId, table.isActive)]
);

export const runs = pgTable(
  'runs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stravaActivityId: bigint('strava_activity_id', { mode: 'number' }).notNull(),
    date: text('date').notNull(),
    startTime: text('start_time'),
    distanceKm: doublePrecision('distance_km').notNull(),
    timeSeconds: integer('time_seconds').notNull(),
    paceSeconds: doublePrecision('pace_seconds').notNull(),
    type: text('type').notNull(),
    notes: text('notes'),
    elevationGain: integer('elevation_gain'),
    avgHr: integer('avg_hr'),
    maxHr: integer('max_hr'),
    avgCadence: integer('avg_cadence'),
    maxCadence: integer('max_cadence'),
    avgWatts: integer('avg_watts'),
    gapPaceSeconds: doublePrecision('gap_pace_seconds'),
    summaryPolyline: text('summary_polyline'),
    stravaUrl: text('strava_url').notNull(),
    source: text('source').notNull().default('strava_api'),
    modality: text('modality').$type<'run' | 'trail'>().default('run'),
    elevationGainM: real('elevation_gain_m'),
    tss: real('tss'),
    acwrRatio: real('acwr_ratio'),
    cadenceAvg: integer('cadence_avg'),
    strideLengthCm: real('stride_length_cm'),
    groundContactTimeMs: integer('ground_contact_time_ms'),
    verticalOscillationCm: real('vertical_oscillation_cm'),
    shoeId: integer('shoe_id').references(() => shoes.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('runs_user_id_strava_activity_id_key').on(table.userId, table.stravaActivityId),
    index('idx_runs_user_date').on(table.userId, table.date),
    index('idx_runs_user_modality').on(table.userId, table.modality),
  ]
);

export const athleteBiometrics = pgTable(
  'athlete_biometrics',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    weightKg: real('weight_kg'),
    bodyFatPct: real('body_fat_pct'),
    restingHr: integer('resting_hr'),
    maxHr: integer('max_hr'),
    vo2MaxEst: real('vo2_max_est'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_athlete_biometrics_user_recorded').on(table.userId, table.recordedAt)]
);

export const athleteZones = pgTable(
  'athlete_zones',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    modality: text('modality').$type<'run' | 'trail'>().default('run').notNull(),
    z1Hr: text('z1_hr'),
    z2Hr: text('z2_hr'),
    z3Hr: text('z3_hr'),
    z4Hr: text('z4_hr'),
    z5Hr: text('z5_hr'),
    z1Pace: text('z1_pace'),
    z2Pace: text('z2_pace'),
    z3Pace: text('z3_pace'),
    z4Pace: text('z4_pace'),
    z5Pace: text('z5_pace'),
    thresholdPaceSeconds: integer('threshold_pace_seconds'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('athlete_zones_user_modality_key').on(table.userId, table.modality)]
);

export const activityStreams = pgTable('activity_streams', {
  id: serial('id').primaryKey(),
  runId: text('run_id')
    .notNull()
    .unique()
    .references(() => runs.id, { onDelete: 'cascade' }),
  latLngJson: jsonb('lat_lng_json'),
  altitudeJson: jsonb('altitude_json'),
  heartrateJson: jsonb('heartrate_json'),
  paceJson: jsonb('pace_json'),
  timeOffsetsJson: jsonb('time_offsets_json'),
});

export const prescribedWorkouts = pgTable(
  'prescribed_workouts',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    modality: text('modality').$type<'run' | 'trail'>().default('run').notNull(),
    date: timestamp('date', { withTimezone: true }).notNull(),
    workoutType: text('workout_type').notNull(),
    targetDistanceKm: real('target_distance_km'),
    targetPace: text('target_pace'),
    targetHrZone: text('target_hr_zone'),
    matchedRunId: text('matched_run_id').references(() => runs.id, { onDelete: 'set null' }),
    complianceScorePct: integer('compliance_score_pct'),
  },
  (table) => [
    index('idx_prescribed_workouts_user_modality_date').on(
      table.userId,
      table.modality,
      table.date
    ),
  ]
);

export const oauthStates = pgTable(
  'oauth_states',
  {
    stateHash: text('state_hash').primaryKey(),
    nonceHash: text('nonce_hash').notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_oauth_states_expires_at').on(table.expiresAt)]
);

export const appInstalls = pgTable('app_installs', {
  installationId: text('installation_id').primaryKey(),
  isPwa: boolean('is_pwa').notNull().default(false),
  platform: text('platform').notNull(),
  appVersion: text('app_version').notNull().default('2.0.0'),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  accessCount: integer('access_count').notNull().default(1),
});

export const offlineRuns = pgTable(
  'offline_runs',
  {
    installationId: text('installation_id')
      .notNull()
      .references(() => appInstalls.installationId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    date: text('date').notNull(),
    startTime: text('start_time'),
    distance: doublePrecision('distance').notNull(),
    timeSeconds: doublePrecision('time_seconds').notNull(),
    paceSeconds: doublePrecision('pace_seconds').notNull(),
    type: text('type').notNull(),
    notes: text('notes'),
    elevationGain: integer('elevation_gain'),
    temperature: doublePrecision('temperature'),
    weather: text('weather'),
    avgHr: integer('avg_hr'),
    maxHr: integer('max_hr'),
    avgCadence: integer('avg_cadence'),
    maxCadence: integer('max_cadence'),
    avgWatts: integer('avg_watts'),
    gapPaceSeconds: doublePrecision('gap_pace_seconds'),
    laps: jsonb('laps'),
    warmup: jsonb('warmup'),
    cooldown: jsonb('cooldown'),
    shoeId: text('shoe_id'),
    planWorkoutId: text('plan_workout_id'),
    stravaActivityId: text('strava_activity_id'),
    stravaUrl: text('strava_url'),
    summaryPolyline: text('summary_polyline'),
    source: text('source'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.installationId, table.id] }),
    index('idx_offline_runs_install_date').on(table.installationId, table.date),
  ]
);

export const cloudRuns = pgTable(
  'cloud_runs',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    date: text('date').notNull(),
    startTime: text('start_time'),
    distance: doublePrecision('distance').notNull(),
    timeSeconds: doublePrecision('time_seconds').notNull(),
    paceSeconds: doublePrecision('pace_seconds').notNull(),
    type: text('type').notNull(),
    notes: text('notes'),
    elevationGain: integer('elevation_gain'),
    temperature: doublePrecision('temperature'),
    weather: text('weather'),
    avgHr: integer('avg_hr'),
    maxHr: integer('max_hr'),
    avgCadence: integer('avg_cadence'),
    maxCadence: integer('max_cadence'),
    avgWatts: integer('avg_watts'),
    gapPaceSeconds: doublePrecision('gap_pace_seconds'),
    laps: jsonb('laps'),
    warmup: jsonb('warmup'),
    cooldown: jsonb('cooldown'),
    shoeId: text('shoe_id'),
    planWorkoutId: text('plan_workout_id'),
    stravaActivityId: text('strava_activity_id'),
    stravaUrl: text('strava_url'),
    summaryPolyline: text('summary_polyline'),
    source: text('source'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('idx_cloud_runs_user_date').on(table.userId, table.date),
  ]
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    installationId: text('installation_id'),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    platform: text('platform').notNull().default('desktop'),
    userAgent: text('user_agent'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_push_subscriptions_user_id').on(table.userId),
    index('idx_push_subscriptions_installation_id').on(table.installationId),
  ]
);

export const feedReactions = pgTable(
  'feed_reactions',
  {
    id: serial('id').primaryKey(),
    feedItemId: text('feed_item_id').notNull(),
    userId: text('user_id').notNull(),
    reactionType: text('reaction_type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('feed_reactions_item_user_type_key').on(
      table.feedItemId,
      table.userId,
      table.reactionType
    ),
    index('idx_feed_reactions_item_id').on(table.feedItemId),
  ]
);

export const feedComments = pgTable(
  'feed_comments',
  {
    id: text('id').primaryKey(),
    feedItemId: text('feed_item_id').notNull(),
    authorId: text('author_id').notNull(),
    authorName: text('author_name').notNull(),
    authorAvatarUrl: text('author_avatar_url'),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_feed_comments_item_created').on(table.feedItemId, table.createdAt)]
);

// Tabela de Amizades / Conexões (legada, mantida para migração segura sem perda de dados)
export const userFriendships = pgTable(
  'user_friendships',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    friendId: text('friend_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').$type<'pending' | 'accepted'>().default('accepted').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.friendId] }),
    index('idx_user_friendships_friend_id').on(table.friendId),
  ]
);

// Tabela Oficial de Amigos persistidos no PostgreSQL
export const userFriends = pgTable(
  'user_friends',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    friendUserId: text('friend_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.friendUserId] }),
    index('idx_user_friends_user_id').on(table.userId),
    index('idx_user_friends_friend_user_id').on(table.friendUserId),
  ]
);

// Tabela de Visualizações do Feed
export const feedViews = pgTable(
  'feed_views',
  {
    id: text('id').primaryKey(),
    targetUserId: text('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewerUserId: text('viewer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewedAt: timestamp('viewed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_feed_views_target_viewed').on(table.targetUserId, table.viewedAt),
    index('idx_feed_views_target_viewer').on(table.targetUserId, table.viewerUserId),
  ]
);

// Tabela de Notificações Sociais em Tempo Real
export const socialNotifications = pgTable(
  'social_notifications',
  {
    id: text('id').primaryKey(),
    recipientUserId: text('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorName: text('actor_name').notNull(),
    actorAvatarUrl: text('actor_avatar_url'),
    type: text('type').$type<'friend_added' | 'feed_viewed'>().notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_social_notifications_recipient_created').on(
      table.recipientUserId,
      table.createdAt
    ),
  ]
);

// Tabela de Eventos de Patrocinadores (Visualizações e Cliques no Diário, Treinador IA e Feed)
export const sponsorEvents = pgTable(
  'sponsor_events',
  {
    id: serial('id').primaryKey(),
    sponsorId: text('sponsor_id').notNull(),
    eventType: text('event_type')
      .$type<'impression' | 'click' | 'contact_open' | 'about_open'>()
      .notNull(),
    placement: text('placement')
      .$type<'meu_diario' | 'treinador_ia' | 'feed'>()
      .notNull(),
    channel: text('channel'),
    installationId: text('installation_id'),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_sponsor_events_sponsor_created').on(table.sponsorId, table.createdAt),
    index('idx_sponsor_events_created_type').on(table.createdAt, table.eventType),
  ]
);

// Tabela de Log de Sessões/Acessos Mensais do App
export const appSessionLogs = pgTable(
  'app_session_logs',
  {
    id: serial('id').primaryKey(),
    installationId: text('installation_id').notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    platform: text('platform').notNull().default('desktop'),
    isPwa: boolean('is_pwa').notNull().default(false),
    sessionCount: integer('session_count').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_app_session_logs_created').on(table.createdAt),
    index('idx_app_session_logs_install_created').on(table.installationId, table.createdAt),
  ]
);

// Tabela de Patrocinadores Geolocalizados para o mapa pós-treino
export const geoSponsors = pgTable(
  'geo_sponsors',
  {
    id: serial('id').primaryKey(),
    nome: text('nome').notNull(),
    logoUrl: text('logo_url'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    raioMetros: integer('raio_metros').default(500).notNull(),
    tituloOferta: text('titulo_oferta').notNull(),
    descricaoOferta: text('descricao_oferta').notNull(),
    linkAcao: text('link_acao'),
    ativo: boolean('ativo').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_geo_sponsors_ativo').on(table.ativo),
    index('idx_geo_sponsors_lat_lng').on(table.lat, table.lng),
    index('idx_geo_sponsors_ativo_lat_lng').on(table.ativo, table.lat, table.lng),
  ]
);

// Tabela Normalizada de Patrocinadores Geolocalizados (vinculada por sponsor_key com sponsor_events)
export const sponsors = pgTable(
  'sponsors',
  {
    id: serial('id').primaryKey(),
    sponsorKey: varchar('sponsor_key', { length: 64 }).notNull().unique(),
    nome: varchar('nome', { length: 120 }).notNull(),
    categoria: varchar('categoria', { length: 80 }).notNull(),
    logoUrl: text('logo_url'),
    ctaUrl: text('cta_url'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    ativo: boolean('ativo').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_sponsors_ativo_lat_lng').on(table.ativo, table.lat, table.lng),
  ]
);



