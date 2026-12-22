import { beforeEach, expect, mock, test } from "bun:test";

const gallery = mock();
const files = mock();
const saveAsync = mock(async () => ({
  uri: "file:///cache/receipt.jpg",
  width: 1600,
  height: 800,
}));
const renderAsync = mock(async () => ({
  width: 3200,
  height: 1600,
  saveAsync,
}));
const context = {
  renderAsync,
  resize: mock(() => context),
};
const manipulate = mock((_uri: string) => context);

mock.module("expo-image-picker", () => ({ launchImageLibraryAsync: gallery }));
mock.module("expo-document-picker", () => ({ getDocumentAsync: files }));
mock.module("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate },
  SaveFormat: { JPEG: "jpeg" },
}));
const { pickReceipt } = await import("./image-picker");

beforeEach(() => {
  gallery.mockReset();
  files.mockReset();
  manipulate.mockClear();
  context.resize.mockClear();
  renderAsync.mockClear();
  saveAsync.mockClear();
});

test("prepara o JPEG de uma imagem da galeria", async () => {
  gallery.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///gallery/print.png", width: 3200, height: 1600 }],
  });
  expect(await pickReceipt("gallery")).toEqual({
    uri: "file:///cache/receipt.jpg",
    mimeType: "image/jpeg",
    width: 1600,
    height: 800,
  });
  expect(manipulate).toHaveBeenCalledWith("file:///gallery/print.png");
  expect(context.resize).toHaveBeenCalledWith({ width: 1600, height: 800 });
  expect(saveAsync).toHaveBeenCalledWith({ format: "jpeg", compress: 0.8 });
  expect(files).not.toHaveBeenCalled();
});

test("lê a cópia local de Arquivos e prepara o mesmo JPEG", async () => {
  files.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///cache/arquivo escolhido.heic" }],
  });
  expect((await pickReceipt("files"))?.uri).toBe("file:///cache/receipt.jpg");
  expect(files).toHaveBeenCalledWith({
    type: "image/*",
    multiple: false,
    copyToCacheDirectory: true,
  });
  expect(manipulate).toHaveBeenCalledWith(
    "file:///cache/arquivo escolhido.heic"
  );
  expect(context.resize).toHaveBeenCalledWith({ width: 1600, height: 800 });
  expect(saveAsync).toHaveBeenCalledWith({ format: "jpeg", compress: 0.8 });
  expect(gallery).not.toHaveBeenCalled();
});

test.each(["gallery", "files"] as const)(
  "cancelar %s evita leitura e preparo",
  async (source) => {
    gallery.mockResolvedValue({ canceled: true, assets: null });
    files.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickReceipt(source)).toBeNull();
    expect(manipulate).not.toHaveBeenCalled();
  }
);
