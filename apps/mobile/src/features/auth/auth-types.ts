import type { TPickedImage } from "@/lib/image-picker";

export type TSignUpInput = {
  email: string;
  password: string;
  displayName: string;
  birthDate: string; // "1991-01-01"
  photo: TPickedImage | null;
};

export type TSignInInput = {
  email: string;
  password: string;
};

export type TSession = {
  userId: string;
  email: string;
};
