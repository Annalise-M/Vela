import { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import styles from './ScreenshotUpload.module.css';

function ScreenshotUpload({ onAnalysis }) {
  const [preview, setPreview] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  const onDrop = useCallback(async (acceptedFiles) => {
    const file = acceptedFiles[0];
    if (!file) return;

    setPreview(URL.createObjectURL(file));
    setError(null);
    setUploading(true);

    const formData = new FormData();
    formData.append('screenshot', file);

    try {
      const res = await fetch('/upload/screenshot', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Upload failed');
      }

      onAnalysis(data.analysis);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }, [onAnalysis]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] },
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024,
    disabled: uploading,
  });

  return (
    <div className={styles.wrapper}>
      <div
        {...getRootProps()}
        className={`${styles.dropzone} ${isDragActive ? styles.active : ''} ${uploading ? styles.disabled : ''}`}
      >
        <input {...getInputProps()} />
        {uploading ? (
          <div className={styles.uploading}>
            <div className={styles.spinner} />
            <p>Analyzing screenshot...</p>
          </div>
        ) : preview ? (
          <div className={styles.previewWrap}>
            <img src={preview} alt="Screenshot preview" className={styles.preview} />
            <p className={styles.hint}>Drop a new screenshot to replace</p>
          </div>
        ) : (
          <div className={styles.placeholder}>
            <p className={styles.dropText}>
              {isDragActive ? 'Drop it here' : 'Drop an Etsy dashboard screenshot'}
            </p>
            <p className={styles.hint}>or click to browse — PNG, JPG, WebP up to 10MB</p>
          </div>
        )}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}

export default ScreenshotUpload;
