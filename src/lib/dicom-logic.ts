import daikon from 'daikon';

export interface ConversionResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  metadata?: {
    patientName?: string;
    patientId?: string;
    studyDate?: string;
    modality?: string;
  };
}

export interface ConversionOptions {
  format: 'image/jpeg' | 'image/png';
  type: 'rx' | 'mammo' | 'ct' | 'mri';
  anonymize: boolean;
}

export async function convertDicomToImage(
  file: File,
  options: ConversionOptions
): Promise<ConversionResult> {
  const { format, type, anonymize } = options;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result as ArrayBuffer;
        const data = new DataView(buffer);
        const image = daikon.Series.parseImage(data);

        if (!image) {
          throw new Error('No se pudo parsear la imagen DICOM');
        }

        const width = image.getCols();
        const height = image.getRows();
        const pixelData = image.getInterpretedData(false, false);

        // Extract metadata
        const metadata = {
          patientName: image.getPatientName() || 'Anónimo',
          patientId: image.getPatientID() || 'N/A',
          studyDate: image.getStudyDate() || 'N/A',
          modality: image.getModality() || 'N/A'
        };

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          throw new Error('No se pudo obtener el contexto del canvas');
        }

        const imageData = ctx.createImageData(width, height);
        
        // Robust normalization: use percentiles to avoid being skewed by outliers
        const sortedPixels = [...pixelData].sort((a, b) => a - b);
        const p5 = sortedPixels[Math.floor(sortedPixels.length * 0.05)];
        const p95 = sortedPixels[Math.floor(sortedPixels.length * 0.95)];
        
        const min = p5;
        const max = p95;
        const range = max - min || 1;

        for (let i = 0; i < pixelData.length; i++) {
          // Normalize based on robust range
          let val = ((pixelData[i] - min) / range) * 255;
          
          // Specific adjustments per type (Gamma)
          if (type === 'mammo') {
            // Mammography usually needs a specific gamma to see dense tissue
            val = 255 * Math.pow(Math.max(0, val) / 255, 0.65);
          } else if (type === 'ct' || type === 'mri') {
            // CT/MRI often benefit from a slightly steeper curve
            val = 255 * Math.pow(Math.max(0, val) / 255, 1.2);
          }

          // Clamp
          val = Math.max(0, Math.min(255, val));
          
          const idx = i * 4;
          imageData.data[idx] = val;
          imageData.data[idx + 1] = val;
          imageData.data[idx + 2] = val;
          imageData.data[idx + 3] = 255;
        }

        ctx.putImageData(imageData, 0, 0);

        canvas.toBlob((blob) => {
          if (blob) {
            const extension = format === 'image/jpeg' ? 'jpg' : 'png';
            let finalName = file.name.replace(/\.[^/.]+$/, "");
            
            if (anonymize) {
              finalName = `ESTUDIO_${type.toUpperCase()}_${Math.random().toString(36).substring(7)}`;
            }

            resolve({
              blob,
              filename: `${finalName}.${extension}`,
              width,
              height,
              metadata: anonymize ? undefined : metadata
            });
          } else {
            reject(new Error('Error al crear el Blob de la imagen'));
          }
        }, format, 0.9);

      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo'));
    reader.readAsArrayBuffer(file);
  });
}
