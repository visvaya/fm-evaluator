/**
 * Drag highlight of the drop area, the legacy `#files-input` picker and drops outside the page.
 *
 * Dropped files are imported by the React handlers (the page in `App.tsx` and the file manager drop
 * zone). A drop they never see, such as one on a dialog mounted on the body, is imported here. The
 * picker and such drops go to `window.handleFiles` (`data/handleFiles.ts`).
 */

// Define global interface extensions
declare global {
  interface Window {
    handleFiles?: (files: File[] | FileList) => Promise<void> | void;
  }
}

const dragCounter = { value: 0 };
const legacyUploadBinding = { bound: false };

function importFiles(files: File[]): void {
  if (files.length > 0) void window.handleFiles?.(files);
}

/**
 * Handles drag enter event
 * Highlights the drop area when files are dragged over
 */
function handleDragEnter(e: DragEvent): void {
  preventDefaults(e);
  const hasFiles = e.dataTransfer?.types?.includes('Files');
  if (!hasFiles) return;

  const dropArea = document.querySelector('#drop-area');

  dragCounter.value += 1;
  if (dropArea && (e.target === dropArea || dropArea.contains(e.target as Node))) {
    dropArea.classList.add('dragover');
  }
}

/**
 * Handles drag leave event
 * Removes highlight when leaving the drop area
 */
function handleDragLeave(e: DragEvent): void {
  preventDefaults(e);
  const dropArea = document.querySelector('#drop-area');
  dragCounter.value -= 1;

  // Only remove class if we've left the dropzone completely
  if (dragCounter.value === 0 && dropArea) {
    dropArea.classList.remove('dragover');
  }
}

/**
 * Handles drag over event
 * Necessary to allow dropping
 */
function handleDragOver(e: DragEvent): void {
  preventDefaults(e);
  const hasFiles = e.dataTransfer?.types?.includes('Files');
  if (!hasFiles) return;

  const dropArea = document.querySelector('#drop-area');

  if (dropArea && (e.target === dropArea || dropArea.contains(e.target as Node))) {
    dropArea.classList.add('dragover');

    e.dataTransfer.dropEffect = 'copy'; // Explicitly show copy cursor
  }
}

/**
 * Ends the highlight after a drop, stops the browser from opening the files and imports those that no
 * React handler took: React cancels the default action of every drop it handles.
 */
function handleDrop(e: DragEvent): void {
  const handled = e.defaultPrevented;
  preventDefaults(e);
  const dropArea = document.querySelector('#drop-area');
  dragCounter.value = 0;

  if (dropArea) dropArea.classList.remove('dragover');

  const files = [...(e.dataTransfer?.files ?? [])];
  if (!handled) importFiles(files);
}

/**
 * Handles file input change event (click to upload)
 */
function handleInputChange(e: Event): void {
  const target = e.target as HTMLInputElement;
  const files = target.files;

  // Copied to an array to prevent a race condition when resetting the input.
  if (files) importFiles([...files]);

  // Reset input so same files can be selected again if needed
  if (target) {
    target.value = '';
  }
}

/**
 * Prevents default browser behavior and stop propagation
 */
function preventDefaults(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

export function bindLegacyUpload(): boolean {
  if (legacyUploadBinding.bound) {
    return true;
  }

  const fileInput = document.querySelector('#files-input');

  if (!fileInput) {
    return false;
  }

  // Not 'drop': handleDrop has to see whether something else took it first.
  const events = ['dragenter', 'dragover', 'dragleave'];
  events.forEach((eventName) => {
    document.addEventListener(eventName, preventDefaults, false);
  });

  document.addEventListener('dragenter', handleDragEnter, false);
  document.addEventListener('dragleave', handleDragLeave, false);
  document.addEventListener('dragover', handleDragOver, false);
  document.addEventListener('drop', handleDrop, false);
  (fileInput as HTMLInputElement).multiple = true;
  fileInput.addEventListener('change', handleInputChange, false);

  legacyUploadBinding.bound = true;
  return true;
}
