export type TMyProfile = {
  displayName: string;
  photoUri: string | null;
  isEmailVerified: boolean;
};

export type TAccountDeletionCheck = {
  rachaCount: number;
  ownedRachas: { id: string; name: string; memberCount: number }[];
  conducting: { rachaId: string; rachaName: string; eventId: string }[];
};
