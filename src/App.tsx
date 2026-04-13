import * as React from 'react';
import { useState, useCallback, useRef, useEffect } from 'react';
import { 
  Upload, 
  FileImage, 
  Download, 
  Settings, 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  FolderOpen,
  X,
  FileText,
  Sun,
  Contrast,
  UserX,
  Info,
  Eye,
  RefreshCcw
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import JSZip from 'jszip';
import { toast, Toaster } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { convertDicomToImage, ConversionResult, ConversionOptions } from '@/src/lib/dicom-logic';

type StudyType = 'rx' | 'mammo' | 'ct' | 'mri';
type OutputFormat = 'image/jpeg' | 'image/png';

interface FileStatus {
  file: File;
  status: 'pending' | 'converting' | 'completed' | 'error';
  result?: ConversionResult;
  error?: string;
  previewUrl?: string;
}

export default function App() {
  const [studyType, setStudyType] = useState<StudyType>('rx');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/jpeg');
  const [anonymize, setAnonymize] = useState(true);
  const [files, setFiles] = useState<FileStatus[]>([]);
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outputDirectory, setOutputDirectory] = useState<FileSystemDirectoryHandle | null>(null);
  
  // Preview state
  const [previewFile, setPreviewFile] = useState<FileStatus | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [currentPreviewUrl, setCurrentPreviewUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Cleanup preview URLs
  useEffect(() => {
    return () => {
      if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    };
  }, [currentPreviewUrl]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const droppedFiles = Array.from(e.dataTransfer.files).filter((f: File) => 
      f.name.toLowerCase().endsWith('.dcm') || f.type === 'application/dicom' || f.name.toLowerCase().includes('dicom')
    );
    
    if (droppedFiles.length === 0) {
      toast.error('Por favor sube archivos DICOM (.dcm)');
      return;
    }

    setFiles(prev => [
      ...prev,
      ...droppedFiles.map(file => ({ file, status: 'pending' as const }))
    ]);
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const selectedFiles = Array.from(e.target.files) as File[];
      setFiles(prev => [
        ...prev,
        ...selectedFiles.map(file => ({ file, status: 'pending' as const }))
      ]);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const selectDirectory = async () => {
    try {
      if ('showDirectoryPicker' in window) {
        try {
          const handle = await (window as any).showDirectoryPicker();
          setOutputDirectory(handle);
          toast.success(`Carpeta seleccionada: ${handle.name}`);
        } catch (err: any) {
          if (err.name === 'SecurityError' || err.name === 'NotAllowedError') {
            toast.error('El navegador bloqueó el acceso a carpetas. Usa el botón "Descargar Todo" para obtener un ZIP.');
          } else if (err.name !== 'AbortError') {
            toast.error('Error al acceder a la carpeta.');
          }
        }
      } else {
        toast.error('Tu navegador no soporta la selección de carpetas. Los archivos se descargarán como un ZIP.');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const detectAndSetModality = (modality: string, currentType: StudyType): StudyType => {
    const m = modality.toUpperCase();
    let detected: StudyType | null = null;
    
    // Improved detection logic
    if (m.includes('MG') || m.includes('MAMMO')) detected = 'mammo';
    else if (m.includes('CT') || m.includes('TOMO')) detected = 'ct';
    else if (m.includes('MR') || m.includes('RESO')) detected = 'mri';
    else if (['CR', 'DX', 'PX', 'RG'].some(v => m.includes(v)) || m.includes('RADIO')) detected = 'rx';

    if (detected && detected !== currentType) {
      setStudyType(detected);
      toast.info(`Detección automática: Modalidad cambiada a ${detected.toUpperCase()} basada en los metadatos.`, {
        id: 'modality-auto-detect',
        duration: 3000
      });
      return detected;
    }
    return currentType;
  };

  const generatePreview = async (fileStatus: FileStatus) => {
    setIsPreviewLoading(true);
    
    const options: ConversionOptions = {
      format: 'image/png',
      type: studyType,
      anonymize: false
    };

    try {
      // First pass to detect modality
      const initialResult = await convertDicomToImage(fileStatus.file, options);
      
      let activeType = studyType;
      if (initialResult.metadata?.modality) {
        activeType = detectAndSetModality(initialResult.metadata.modality, studyType);
      }

      // If modality changed, re-convert with new settings (gamma, etc)
      let finalResult = initialResult;
      if (activeType !== studyType) {
        finalResult = await convertDicomToImage(fileStatus.file, { ...options, type: activeType });
      }

      if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
      const url = URL.createObjectURL(finalResult.blob);
      setCurrentPreviewUrl(url);
    } catch (err) {
      toast.error('Error al generar previsualización');
      console.error(err);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handlePreviewClick = (fileStatus: FileStatus) => {
    setPreviewFile(fileStatus);
    generatePreview(fileStatus);
  };

  const startConversion = async () => {
    if (files.length === 0) return;
    
    setIsConverting(true);
    setProgress(0);
    
    const updatedFiles = [...files];
    let completedCount = 0;

    for (let i = 0; i < updatedFiles.length; i++) {
      if (updatedFiles[i].status === 'completed') {
        completedCount++;
        continue;
      }

      updatedFiles[i].status = 'converting';
      setFiles([...updatedFiles]);

      try {
        // Auto-detect modality for each file if possible
        const options: ConversionOptions = {
          format: outputFormat,
          type: studyType,
          anonymize
        };

        const result = await convertDicomToImage(updatedFiles[i].file, options);
        
        let finalResult = result;
        if (result.metadata?.modality) {
          const detectedType = detectAndSetModality(result.metadata.modality, studyType);
          if (detectedType !== studyType) {
            finalResult = await convertDicomToImage(updatedFiles[i].file, { ...options, type: detectedType });
          }
        }

        updatedFiles[i].status = 'completed';
        updatedFiles[i].result = finalResult;
        completedCount++;
      } catch (err) {
        updatedFiles[i].status = 'error';
        updatedFiles[i].error = err instanceof Error ? err.message : 'Error desconocido';
      }

      setFiles([...updatedFiles]);
      setProgress((completedCount / files.length) * 100);
    }

    setIsConverting(false);
    toast.success('Conversión finalizada');
  };

  const downloadAll = async () => {
    const completedFiles = files.filter(f => f.status === 'completed' && f.result);
    if (completedFiles.length === 0) return;

    if (outputDirectory) {
      try {
        for (const f of completedFiles) {
          if (f.result) {
            const fileHandle = await outputDirectory.getFileHandle(f.result.filename, { create: true });
            const writable = await (fileHandle as any).createWritable();
            await writable.write(f.result.blob);
            await writable.close();
          }
        }
        toast.success('Archivos guardados en la carpeta seleccionada');
        return;
      } catch (err) {
        console.error(err);
        toast.error('Error al guardar en la carpeta. Intentando descarga ZIP...');
      }
    }

    if (completedFiles.length === 1 && completedFiles[0].result) {
      const url = URL.createObjectURL(completedFiles[0].result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = completedFiles[0].result.filename;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const zip = new JSZip();
      completedFiles.forEach(f => {
        if (f.result) {
          zip.file(f.result.filename, f.result.blob);
        }
      });
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dicom_converted_${new Date().getTime()}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 font-sans flex flex-col">
      <Toaster position="top-center" richColors />
      
      <div className="max-w-5xl mx-auto space-y-8 flex-1 w-full">
        {/* Header */}
        <header className="text-center space-y-6">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center"
          >
            <div className="relative group">
              <img 
                src="https://www.unpaz.edu.ar/sites/default/files/unpaz_logo_0.png" 
                alt="UNPAZ Logo" 
                className="h-28 md:h-32 object-contain transition-transform duration-500 group-hover:scale-105"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  target.style.display = 'none';
                  const parent = target.parentElement;
                  if (parent && !parent.querySelector('.logo-fallback')) {
                    const container = document.createElement('div');
                    container.className = 'logo-fallback flex flex-col items-center';
                    container.innerHTML = `
                      <span class="text-6xl font-black text-slate-900 tracking-tighter leading-none">UNPAZ</span>
                      <span class="text-[10px] font-bold text-slate-500 uppercase tracking-[0.3em] mt-1">Universidad Nacional de José C. Paz</span>
                    `;
                    parent.appendChild(container);
                  }
                }}
              />
            </div>
            <div className="mt-6 space-y-2">
              <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
                Convertidor de Imágenes DICOM
              </h1>
              <p className="text-lg text-slate-500 max-w-2xl mx-auto">
                Transforma tus estudios médicos a formatos estándar con procesamiento optimizado.
              </p>
            </div>
          </motion.div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Settings Sidebar */}
          <div className="lg:col-span-4 space-y-6">
            <Card className="shadow-sm border-slate-200">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Settings className="w-4 h-4 text-primary" />
                  Configuración
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-3">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Tipo de Estudio</Label>
                  <RadioGroup 
                    value={studyType} 
                    onValueChange={(v) => setStudyType(v as StudyType)}
                    className="grid grid-cols-2 gap-2"
                  >
                    {[
                      { id: 'rx', label: 'Rayos X' },
                      { id: 'mammo', label: 'Mamografía' },
                      { id: 'ct', label: 'Tomografía' },
                      { id: 'mri', label: 'Resonancia' }
                    ].map((item) => (
                      <div key={item.id} className="flex items-center space-x-2 border rounded-lg p-2 cursor-pointer hover:bg-slate-50 transition-colors">
                        <RadioGroupItem value={item.id} id={item.id} />
                        <Label htmlFor={item.id} className="flex-1 cursor-pointer text-sm">{item.label}</Label>
                      </div>
                    ))}
                  </RadioGroup>
                  <p className="text-[10px] text-slate-400 italic">La modalidad se detectará automáticamente al procesar.</p>
                </div>

                <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-medium flex items-center gap-2">
                      <UserX className="w-4 h-4 text-slate-500" />
                      Anonimizar
                    </Label>
                    <p className="text-[10px] text-slate-400">Elimina datos del paciente</p>
                  </div>
                  <Switch checked={anonymize} onCheckedChange={setAnonymize} />
                </div>

                <div className="space-y-3">
                  <Label htmlFor="format" className="text-xs font-semibold uppercase tracking-wider text-slate-500">Formato de Salida</Label>
                  <Select value={outputFormat} onValueChange={(v) => setOutputFormat(v as OutputFormat)}>
                    <SelectTrigger id="format">
                      <SelectValue placeholder="Seleccionar formato" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="image/jpeg">JPG (Comprimido)</SelectItem>
                      <SelectItem value="image/png">PNG (Sin pérdida)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-3">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Carpeta de Salida</Label>
                  <Button 
                    variant="outline" 
                    className="w-full justify-start gap-2 text-sm"
                    onClick={selectDirectory}
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span className="truncate">{outputDirectory ? outputDirectory.name : 'Seleccionar carpeta...'}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Main Content */}
          <div className="lg:col-span-8 space-y-6">
            {/* Dropzone */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop}
              className="border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center hover:border-primary/50 hover:bg-primary/5 transition-all cursor-pointer group bg-white shadow-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <input 
                type="file" 
                multiple 
                accept=".dcm" 
                className="hidden" 
                ref={fileInputRef}
                onChange={handleFileSelect}
              />
              <div className="flex flex-col items-center gap-4">
                <div className="p-4 bg-slate-50 rounded-full shadow-sm group-hover:scale-110 transition-transform border border-slate-100">
                  <Upload className="w-8 h-8 text-slate-400 group-hover:text-primary" />
                </div>
                <div>
                  <p className="text-lg font-medium text-slate-700">Arrastra tus archivos DICOM aquí</p>
                  <p className="text-sm text-slate-400">o haz clic para buscar en tu equipo</p>
                </div>
              </div>
            </div>

            {/* File List */}
            {files.length > 0 && (
              <Card className="overflow-hidden shadow-sm border-slate-200">
                <CardHeader className="bg-slate-50/50 border-b border-slate-100">
                  <div className="flex justify-between items-center">
                    <CardTitle className="text-sm font-medium">
                      Archivos cargados ({files.length})
                    </CardTitle>
                    <Button variant="ghost" size="sm" onClick={() => setFiles([])} className="text-slate-500 hover:text-destructive h-8">
                      Limpiar todo
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-0 max-h-[400px] overflow-y-auto">
                  <div className="divide-y divide-slate-100">
                    {files.map((fileStatus, idx) => (
                      <div key={idx} className="p-4 flex items-center justify-between group hover:bg-slate-50 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-2 bg-slate-100 rounded-lg">
                            <FileText className="w-4 h-4 text-slate-500" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-700 truncate">{fileStatus.file.name}</p>
                            <p className="text-[10px] text-slate-400">{(fileStatus.file.size / 1024 / 1024).toFixed(2)} MB</p>
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-2">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-8 w-8 text-slate-400 hover:text-primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePreviewClick(fileStatus);
                            }}
                            title="Previsualizar"
                          >
                            <Eye className="w-4 h-4" />
                          </Button>

                          {fileStatus.status === 'converting' && (
                            <Loader2 className="w-4 h-4 text-primary animate-spin" />
                          )}
                          {fileStatus.status === 'completed' && (
                            <CheckCircle2 className="w-4 h-4 text-green-500" />
                          )}
                          {fileStatus.status === 'error' && (
                            <div className="flex items-center gap-1 text-destructive">
                              <AlertCircle className="w-4 h-4" />
                              <span className="text-[10px] hidden sm:inline">{fileStatus.error}</span>
                            </div>
                          )}
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFile(idx);
                            }}
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
                <CardFooter className="bg-slate-50/50 p-4 flex flex-col gap-4 border-t border-slate-100">
                  {isConverting && (
                    <div className="w-full space-y-2">
                      <div className="flex justify-between text-[10px] font-medium text-slate-500">
                        <span>Procesando archivos...</span>
                        <span>{Math.round(progress)}%</span>
                      </div>
                      <Progress value={progress} className="h-1.5" />
                    </div>
                  )}
                  
                  <div className="flex w-full gap-3">
                    <Button 
                      className="flex-1 gap-2" 
                      disabled={isConverting || files.length === 0}
                      onClick={startConversion}
                    >
                      {isConverting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Loader2 className="w-4 h-4" />}
                      Convertir Archivos
                    </Button>
                    
                    <Button 
                      variant="secondary" 
                      className="gap-2"
                      disabled={isConverting || !files.some(f => f.status === 'completed')}
                      onClick={downloadAll}
                    >
                      <Download className="w-4 h-4" />
                      Descargar Todo
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Preview Dialog - Optimized for Image priority */}
      <Dialog open={!!previewFile} onOpenChange={(open) => !open && setPreviewFile(null)}>
        <DialogContent className="max-w-[95vw] w-full max-h-[95vh] h-[95vh] flex flex-col p-0 overflow-hidden border-none bg-slate-900 shadow-2xl">
          <div className="flex flex-col h-full">
            {/* Header */}
            <div className="p-4 bg-white border-b flex items-center justify-between shrink-0">
              <div className="min-w-0 flex-1 pr-4">
                <div className="flex items-center gap-2">
                  <Eye className="w-5 h-5 text-primary shrink-0" />
                  <h2 className="text-lg font-bold text-slate-900 truncate">
                    {previewFile?.file.name}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vista previa optimizada • Modalidad: <span className="font-bold text-primary">{studyType.toUpperCase()}</span>
                </p>
              </div>
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setPreviewFile(null)} 
                className="rounded-full hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
            
            {/* Image Content */}
            <div className="flex-1 relative flex items-center justify-center p-4 bg-slate-950 overflow-hidden">
              {isPreviewLoading && (
                <div className="absolute inset-0 z-10 bg-slate-900/50 flex flex-col items-center justify-center text-white backdrop-blur-sm">
                  <Loader2 className="w-12 h-12 animate-spin text-primary mb-4" />
                  <p className="text-sm animate-pulse">Procesando imagen...</p>
                </div>
              )}
              
              {currentPreviewUrl ? (
                <div className="w-full h-full flex items-center justify-center">
                  <img 
                    src={currentPreviewUrl} 
                    alt="DICOM Preview" 
                    className="max-w-full max-h-full object-contain shadow-2xl"
                    style={{ imageRendering: 'auto' }}
                  />
                </div>
              ) : !isPreviewLoading && (
                <p className="text-slate-400">No se pudo cargar la previsualización</p>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-800 text-white flex justify-between items-center text-xs shrink-0">
              <div className="flex gap-6">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-slate-400" />
                  <span className="hidden sm:inline">Detección automática activa</span>
                  <span className="sm:hidden">Auto-detect</span>
                </div>
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-slate-400" />
                  <span>{outputFormat.split('/')[1].toUpperCase()}</span>
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setPreviewFile(null)} className="h-8">
                Cerrar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Footer */}
      <footer className="mt-12 py-8 border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">
            Mg. Lic. Prof. Leandro Guerschberg - UNPAZ - 2026
          </p>
          <p className="text-xs text-slate-500 max-w-2xl mx-auto leading-relaxed">
            Herramienta Educativa y Gratuita. Usala, compartila, pero siempre cita la fuente.
          </p>
          <div className="pt-4 flex justify-center gap-4 text-[10px] text-slate-400 uppercase tracking-widest">
            <span>Radiología</span>
            <span>•</span>
            <span>Mamografía</span>
            <span>•</span>
            <span>Tomografía</span>
            <span>•</span>
            <span>Resonancia</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
