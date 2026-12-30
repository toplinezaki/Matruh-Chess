import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, RotateCcw, Check, X, Trash2 } from 'lucide-react';

interface CameraModalProps {
  open: boolean;
  playerColor: 'w' | 'b';
  playerName: string;
  currentPhoto: string;
  onSave: (color: 'w' | 'b', dataUrl: string) => void;
  onClose: () => void;
}

const AVATAR_SIZE = 160;

function cropSquareToDataUrl(source: HTMLVideoElement | HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const sw =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const sh =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!sw || !sh) return '';

  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;

  ctx.drawImage(source, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  return canvas.toDataURL('image/jpeg', 0.8);
}

export const CameraModal: React.FC<CameraModalProps> = ({
  open,
  playerColor,
  playerName,
  currentPhoto,
  onSave,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [preview, setPreview] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [error, setError] = useState('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setError('');
    setPreview('');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera not available in this browser. Use Upload Photo below.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setError('Could not access camera. Please allow camera permission or upload a photo.');
    }
  };

  useEffect(() => {
    if (open) {
      setPreview('');
      setError('');
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [open, playerColor]);

  if (!open) return null;

  const handleCapture = () => {
    if (!videoRef.current) return;
    const dataUrl = cropSquareToDataUrl(videoRef.current);
    if (dataUrl) {
      setPreview(dataUrl);
      stopCamera();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = cropSquareToDataUrl(img);
        if (dataUrl) {
          stopCamera();
          setPreview(dataUrl);
          setError('');
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (!preview) return;
    onSave(playerColor, preview);
    onClose();
  };

  const handleRemove = () => {
    onSave(playerColor, '');
    onClose();
  };

  return (
    <div className="cm-modal-backdrop" onClick={onClose}>
      <div className="cm-camera-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Player camera photo">
        <div className="cm-drawer-header">
          <div>
            <h2>
              <Camera size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Photo — {playerName || (playerColor === 'w' ? 'White' : 'Black')}
            </h2>
            <p className="cm-drawer-sub">
              {playerColor === 'w' ? 'White Player' : 'Black Player'}
            </p>
          </div>
          <button type="button" className="cm-icon-btn" onClick={onClose} aria-label="Close camera">
            <X size={18} />
          </button>
        </div>

        <div className="cm-camera-body">
          <div className="cm-camera-stage">
            {preview ? (
              <img src={preview} alt="Captured player" className="cm-camera-preview" />
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`cm-camera-video ${cameraActive ? '' : 'cm-hidden'}`}
              />
            )}
            {!preview && !cameraActive && (
              <div className="cm-camera-placeholder">
                <Camera size={32} />
                <span>{error || 'Starting camera…'}</span>
              </div>
            )}
          </div>

          {error && <div className="cm-auth-error">{error}</div>}

          <div className="cm-camera-actions">
            {preview ? (
              <>
                <button type="button" className="cm-btn cm-btn-secondary" onClick={startCamera}>
                  <RotateCcw size={15} /> Retake
                </button>
                <button type="button" className="cm-btn cm-btn-primary" onClick={handleSave}>
                  <Check size={15} /> Save Photo
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="cm-btn cm-btn-primary"
                  onClick={handleCapture}
                  disabled={!cameraActive}
                >
                  <Camera size={15} /> Take Photo
                </button>
                <button
                  type="button"
                  className="cm-btn cm-btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} /> Upload
                </button>
              </>
            )}
          </div>

          {currentPhoto && (
            <button type="button" className="cm-btn cm-btn-danger cm-btn-sm" onClick={handleRemove}>
              <Trash2 size={14} /> Remove Current Photo
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="user"
            className="cm-hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>
    </div>
  );
};
