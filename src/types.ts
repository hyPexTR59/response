export type KickBadge = {
  text?: string;
  type?: string;
  count?: number;
};

export type KickIdentity = {
  username_color?: string | null;
  badges?: KickBadge[];
} | null;

export type KickUser = {
  user_id: number;
  username: string;
  profile_picture?: string | null;
  is_verified?: boolean;
  channel_slug?: string | null;
  identity?: KickIdentity;
};

export type KickChatMessageEvent = {
  message_id: string;
  broadcaster: KickUser;
  sender: KickUser;
  content: string;
  created_at?: string;
};

export type OverlayMessage = {
  id: string;
  username: string;
  avatar: string | null;
  text: string;
  color: string | null;
  badges: string[];
  createdAt: string;
};

export type StoredAuth = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope: string;
  broadcasterUserId: number;
  broadcasterUsername: string;
  broadcasterAvatarUrl?: string | null;
  broadcasterChannelSlug?: string | null;
};

export type PanelSettings = {
  channel: string;
  chatroomId: string;
  command: string;
  altCommand: string;
  cooldown: number;
  autoCooldown: boolean;
  displaySeconds: number;
  testSpawnCount: number;
  labelFontSize: number;
  scoreFontSize: number;
  starSize: number;
  soundEnabled: boolean;
  soundVolume: number;
  scoreChatEnabled: boolean;
  theme: string;
  targetMovement: string;
  backgroundVisible: boolean;
  cloudsVisible: boolean;
  targetVisible: boolean;
  effectsVisible: boolean;
  labelsVisible: boolean;
  pixelPlushUrl: string;
  testUser: string;
  testMessage: string;
};

export type V2ThemeCatalogEntry = {
  id: string;
  label: string;
  sceneWidth: number;
  sceneHeight: number;
  targetWidth: number;
  targetOffset: number;
  targetYOffset: number;
  targetWalls: number;
  targetCollideLand: number;
  parachuteOffset: number;
  target: string[];
  targetOverlay: string[];
  targetFront: string[];
  targetFrontlay: string[];
  targetSplash: string[];
  targetSplishsplash: string[];
  targetBoosh: string[];
  targetStickies: string[];
  clouds: string[];
  parachutes: string[];
  droplets: string[];
  characters: Array<{
    id: string;
    front: string[];
    left: string[];
    right: string[];
    back: string[];
  }>;
  sounds: {
    target: string | null;
    queue: string | null;
    drop: string | null;
    parachute: string | null;
  };
  background: string | null;
};
