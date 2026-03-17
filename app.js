const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".avif", ".heic"];

const pickFolderButton = document.querySelector("#pick-folder-button");
const folderList = document.querySelector("#folder-list");
const folderCount = document.querySelector("#folder-count");
const emptyState = document.querySelector("#empty-state");
const viewerContent = document.querySelector("#viewer-content");
const selectedFolderName = document.querySelector("#selected-folder-name");
const selectedFolderMeta = document.querySelector("#selected-folder-meta");
const heroImage = document.querySelector("#hero-image");
const filmstrip = document.querySelector("#filmstrip");
const imageCount = document.querySelector("#image-count");
const deleteFolderButton = document.querySelector("#delete-folder-button");
const collapseHeaderButton = document.querySelector("#collapse-header-button");
const toggleHeaderButton = document.querySelector("#toggle-header-button");
const folderItemTemplate = document.querySelector("#folder-item-template");
const thumbnailTemplate = document.querySelector("#thumbnail-template");
const appShell = document.querySelector(".app-shell");

let folders = [];
let currentObjectUrls = [];
let parentDirectoryHandle = null;
let selectedFolderIndex = -1;
let selectedImageIndex = -1;
let activePane = "folders";

pickFolderButton.addEventListener("click", async () => {
  if (!window.showDirectoryPicker) {
    window.alert(getUnsupportedBrowserMessage());
    return;
  }

  clearObjectUrls();
  resetViewer();
  folderList.replaceChildren();
  folderCount.textContent = "読み込み中...";

  try {
    parentDirectoryHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    folders = await collectFolders(parentDirectoryHandle);
    renderFolderList();

    if (folders.length > 0) {
      await selectFolder(0);
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      console.error(error);
      window.alert("フォルダの読み込みに失敗しました。");
    }
    folderCount.textContent = "0 folders";
  }
});

deleteFolderButton.addEventListener("click", async () => {
  const folder = folders[selectedFolderIndex];
  if (!folder || !parentDirectoryHandle) {
    return;
  }

  const shouldDelete = window.confirm(
    `「${folder.name}」フォルダを削除します。\n中の画像もまとめて削除され、この操作は元に戻せません。`,
  );

  if (!shouldDelete) {
    return;
  }

  deleteFolderButton.disabled = true;
  deleteFolderButton.textContent = "削除中...";

  try {
    await ensureWritePermission(parentDirectoryHandle);
    await parentDirectoryHandle.removeEntry(folder.name, { recursive: true });
    clearObjectUrls();
    folders = await collectFolders(parentDirectoryHandle);
    renderFolderList();

    if (folders.length > 0) {
      const nextIndex = Math.min(selectedFolderIndex, folders.length - 1);
      await selectFolder(nextIndex);
    } else {
      resetViewer();
    }
  } catch (error) {
    console.error(error);
    window.alert("フォルダ削除に失敗しました。ブラウザの書き込み権限を確認してください。");
  } finally {
    deleteFolderButton.disabled = false;
    deleteFolderButton.textContent = "このフォルダを削除";
  }
});

collapseHeaderButton.addEventListener("click", () => {
  appShell.classList.add("header-collapsed");
  toggleHeaderButton.classList.remove("hidden");
});

toggleHeaderButton.addEventListener("click", () => {
  appShell.classList.remove("header-collapsed");
  toggleHeaderButton.classList.add("hidden");
});

document.addEventListener("keydown", (event) => {
  if (selectedFolderIndex < 0) {
    return;
  }

  if (event.target instanceof HTMLElement) {
    const tagName = event.target.tagName;
    if (tagName === "INPUT" || tagName === "TEXTAREA" || event.target.isContentEditable) {
      return;
    }
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    void stepActiveSelection(-1);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    void stepActiveSelection(1);
  }
});

async function collectFolders(parentHandle) {
  const collected = [];

  for await (const [name, handle] of parentHandle.entries()) {
    if (handle.kind !== "directory") {
      continue;
    }

    const images = await collectImages(handle);
    if (images.length === 0) {
      continue;
    }

    const coverUrl = await createObjectUrl(images[0].fileHandle);
    collected.push({
      name,
      handle,
      images,
      coverUrl,
    });
  }

  collected.sort((left, right) => left.name.localeCompare(right.name, "ja"));
  return collected;
}

async function collectImages(directoryHandle) {
  const images = [];

  for await (const [name, handle] of directoryHandle.entries()) {
    if (handle.kind !== "file" || !isImageFile(name)) {
      continue;
    }

    images.push({
      name,
      fileHandle: handle,
    });
  }

  images.sort((left, right) => left.name.localeCompare(right.name, "ja"));
  return images;
}

function isImageFile(filename) {
  const lower = filename.toLowerCase();
  return IMAGE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function renderFolderList() {
  folderList.replaceChildren();
  folderCount.textContent = `${folders.length} folders`;

  if (folders.length === 0) {
    const message = document.createElement("p");
    message.className = "subtitle";
    message.textContent = "画像を含むサブフォルダが見つかりませんでした。";
    folderList.append(message);
    return;
  }

  folders.forEach((folder, index) => {
    const fragment = folderItemTemplate.content.cloneNode(true);
    const button = fragment.querySelector(".folder-item");
    const thumb = fragment.querySelector(".folder-thumb");
    const name = fragment.querySelector(".folder-name");
    const meta = fragment.querySelector(".folder-meta");

    thumb.src = folder.coverUrl;
    thumb.alt = `${folder.name} cover`;
    name.textContent = folder.name;
    meta.textContent = `${folder.images.length} images`;
    button.dataset.index = String(index);
    button.addEventListener("click", () => {
      activePane = "folders";
      void selectFolder(index);
    });

    folderList.append(fragment);
  });
}

async function selectFolder(index) {
  activePane = "folders";
  selectedFolderIndex = index;
  selectedImageIndex = 0;
  const folder = folders[index];

  setActiveFolderButton(index);
  selectedFolderName.textContent = folder.name;
  selectedFolderMeta.textContent = `先頭画像: ${folder.images[0].name}`;
  imageCount.textContent = `${folder.images.length} images`;
  emptyState.classList.add("hidden");
  viewerContent.classList.remove("hidden");

  await renderFilmstrip(folder);
  await selectImage(0);
}

function setActiveFolderButton(index) {
  for (const button of folderList.querySelectorAll(".folder-item")) {
    button.classList.toggle("is-active", Number(button.dataset.index) === index);
  }
}

async function renderFilmstrip(folder) {
  filmstrip.replaceChildren();

  for (const [index, image] of folder.images.entries()) {
    const fragment = thumbnailTemplate.content.cloneNode(true);
    const button = fragment.querySelector(".thumb-button");
    const thumb = fragment.querySelector(".thumb-image");
    const imageUrl = await createObjectUrl(image.fileHandle);

    button.dataset.index = String(index);
    thumb.src = imageUrl;
    thumb.alt = image.name;
    button.classList.toggle("is-active", index === 0);
    button.addEventListener("click", async () => {
      activePane = "images";
      await selectImage(index);
    });

    filmstrip.append(fragment);
  }
}

function setActiveThumbnail(activeButton) {
  for (const button of filmstrip.querySelectorAll(".thumb-button")) {
    button.classList.toggle("is-active", button === activeButton);
  }
}

async function setHeroImage(fileHandle, altText) {
  const imageUrl = await createObjectUrl(fileHandle);
  heroImage.src = imageUrl;
  heroImage.alt = altText;
}

async function stepSelectedImage(direction) {
  const folder = folders[selectedFolderIndex];
  if (!folder) {
    return;
  }

  const nextIndex = Math.max(0, Math.min(folder.images.length - 1, selectedImageIndex + direction));
  if (nextIndex === selectedImageIndex) {
    return;
  }

  await selectImage(nextIndex);
}

async function stepSelectedFolder(direction) {
  const nextIndex = Math.max(0, Math.min(folders.length - 1, selectedFolderIndex + direction));
  if (nextIndex === selectedFolderIndex) {
    return;
  }

  await selectFolder(nextIndex);

  const activeButton = folderList.querySelector(`.folder-item[data-index="${nextIndex}"]`);
  if (activeButton) {
    activeButton.scrollIntoView({ block: "nearest" });
  }
}

async function stepActiveSelection(direction) {
  if (activePane === "images") {
    await stepSelectedImage(direction);
    return;
  }

  await stepSelectedFolder(direction);
}

async function selectImage(index) {
  const folder = folders[selectedFolderIndex];
  if (!folder || !folder.images[index]) {
    return;
  }

  activePane = "images";
  selectedImageIndex = index;
  const image = folder.images[index];
  const activeButton = filmstrip.querySelector(`.thumb-button[data-index="${index}"]`);

  if (activeButton) {
    setActiveThumbnail(activeButton);
    activeButton.scrollIntoView({ block: "nearest" });
  }

  selectedFolderMeta.textContent = `画像 ${index + 1}/${folder.images.length}: ${image.name}`;
  await setHeroImage(image.fileHandle, image.name);
}

async function createObjectUrl(fileHandle) {
  const file = await fileHandle.getFile();
  const url = URL.createObjectURL(file);
  currentObjectUrls.push(url);
  return url;
}

function clearObjectUrls() {
  currentObjectUrls.forEach((url) => URL.revokeObjectURL(url));
  currentObjectUrls = [];
}

function resetViewer() {
  activePane = "folders";
  selectedFolderIndex = -1;
  selectedImageIndex = -1;
  emptyState.classList.remove("hidden");
  viewerContent.classList.add("hidden");
  heroImage.removeAttribute("src");
  filmstrip.replaceChildren();
  selectedFolderName.textContent = "";
  selectedFolderMeta.textContent = "";
  imageCount.textContent = "0 images";
}

function getUnsupportedBrowserMessage() {
  const userAgent = navigator.userAgent.toLowerCase();
  const isBraveLike = navigator.brave || userAgent.includes("brave");

  if (isBraveLike) {
    return "Brave では File System Access API が無効なことがあります。brave://flags/#file-system-access-api を開いて有効化し、Brave を再起動してからもう一度試してください。";
  }

  return "このブラウザはフォルダ選択 API に未対応です。Chrome または Edge で開いてください。";
}

async function ensureWritePermission(handle) {
  if (!handle.queryPermission || !handle.requestPermission) {
    return;
  }

  const query = await handle.queryPermission({ mode: "readwrite" });
  if (query === "granted") {
    return;
  }

  const request = await handle.requestPermission({ mode: "readwrite" });
  if (request !== "granted") {
    throw new DOMException("Write permission denied.", "NotAllowedError");
  }
}
