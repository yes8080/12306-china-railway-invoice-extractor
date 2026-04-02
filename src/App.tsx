import React, { useState, useCallback, useRef, useEffect } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { UploadCloud, FileText, CheckCircle, AlertCircle, Download, Trash2, Loader2, FileArchive, Eye, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { extractDateFromPDF } from './lib/pdfProcessor';
import { cn } from './lib/utils';

// Set up the worker for react-pdf
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.zhimg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

export interface ProcessedFile {
  id: string;
  originalName: string;
  newName: string;
  date: string | null;
  status: 'success' | 'skipped' | 'error';
  blob: Blob;
}

export default function App() {
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [files, setFiles] = useState<ProcessedFile[]>([]);
  const [previewFile, setPreviewFile] = useState<ProcessedFile | null>(null);
  const [numPages, setNumPages] = useState<number>(1);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Suppress harmless PDF.js system font warnings
  useEffect(() => {
    const originalWarn = console.warn;
    console.warn = (...args) => {
      if (args[0] && typeof args[0] === 'string' && args[0].includes('Cannot load system font')) {
        return;
      }
      originalWarn(...args);
    };
    return () => {
      console.warn = originalWarn;
    };
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const processPDF = async (buffer: ArrayBuffer, originalName: string): Promise<ProcessedFile> => {
    const blob = new Blob([buffer], { type: 'application/pdf' });
    const id = Math.random().toString(36).substring(7);
    
    if (/^[0-9]{8}_/.test(originalName)) {
      return {
        id,
        originalName,
        newName: originalName,
        date: originalName.substring(0, 8),
        status: 'skipped',
        blob
      };
    }
    
    try {
      const date = await extractDateFromPDF(buffer);
      if (date) {
        return {
          id,
          originalName,
          newName: `${date}_${originalName}`,
          date,
          status: 'success',
          blob
        };
      } else {
        return {
          id,
          originalName,
          newName: originalName,
          date: null,
          status: 'error',
          blob
        };
      }
    } catch (e) {
      return {
        id,
        originalName,
        newName: originalName,
        date: null,
        status: 'error',
        blob
      };
    }
  };

  const processFiles = async (inputFiles: FileList | File[]) => {
    setIsProcessing(true);
    const newResults: ProcessedFile[] = [];
    
    for (let i = 0; i < inputFiles.length; i++) {
      const file = inputFiles[i];
      if (file.name.toLowerCase().endsWith('.zip')) {
        try {
          const zip = await JSZip.loadAsync(file);
          const pdfFiles = Object.values(zip.files).filter(f => !f.dir && f.name.toLowerCase().endsWith('.pdf'));
          
          for (const pdfFile of pdfFiles) {
            const buffer = await pdfFile.async('arraybuffer');
            const originalName = pdfFile.name.split('/').pop() || pdfFile.name;
            const result = await processPDF(buffer, originalName);
            newResults.push(result);
          }
        } catch (e) {
          console.error(`Failed to process ZIP ${file.name}`, e);
        }
      } else if (file.name.toLowerCase().endsWith('.pdf')) {
        const buffer = await file.arrayBuffer();
        const result = await processPDF(buffer, file.name);
        newResults.push(result);
      }
    }
    
    setFiles(prev => [...prev, ...newResults]);
    setIsProcessing(false);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  }, []);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const downloadFile = (file: ProcessedFile) => {
    saveAs(file.blob, file.newName);
  };

  const downloadAll = async () => {
    if (files.length === 0) return;
    
    const zip = new JSZip();
    files.forEach(file => {
      zip.file(file.newName, file.blob);
    });
    
    const content = await zip.generateAsync({ type: 'blob' });
    saveAs(content, `发票打包_${new Date().getTime()}.zip`);
  };

  const clearAll = () => {
    setFiles([]);
  };

  const removeFile = (id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
  };

  const openPreview = (file: ProcessedFile) => {
    setPreviewFile(file);
    setPageNumber(1);
  };

  const closePreview = () => {
    setPreviewFile(null);
  };

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const successCount = files.filter(f => f.status === 'success' || f.status === 'skipped').length;
  const errorCount = files.filter(f => f.status === 'error').length;

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans selection:bg-blue-100">
      <div className="max-w-5xl mx-auto px-4 py-12">
        <header className="mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-gray-900 mb-2">国铁发票日期提取器</h1>
          <p className="text-gray-500">纯前端本地处理，支持 ZIP 压缩包和 PDF 文件，自动提取乘车日期并重命名</p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1 space-y-6">
            <div
              className={cn(
                "relative flex flex-col items-center justify-center p-10 border-2 border-dashed rounded-2xl transition-all duration-200 bg-white",
                isDragging ? "border-blue-500 bg-blue-50/50 scale-[1.02]" : "border-gray-300 hover:border-gray-400 hover:bg-gray-50",
                isProcessing && "opacity-50 pointer-events-none"
              )}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                multiple
                accept=".pdf,.zip"
                onChange={handleFileInput}
              />
              
              <div className="w-16 h-16 mb-4 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
                {isProcessing ? (
                  <Loader2 className="w-8 h-8 animate-spin" />
                ) : (
                  <UploadCloud className="w-8 h-8" />
                )}
              </div>
              
              <h3 className="text-lg font-medium text-gray-900 mb-1">
                {isProcessing ? '正在处理中...' : '点击或拖拽文件到这里'}
              </h3>
              <p className="text-sm text-gray-500 text-center">
                支持 .zip 和 .pdf 格式<br/>数据仅在浏览器本地处理
              </p>
            </div>

            {files.length > 0 && (
              <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
                <h3 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-4">处理统计</h3>
                <div className="grid grid-cols-2 gap-4 mb-6">
                  <div className="bg-green-50 rounded-xl p-4 border border-green-100">
                    <div className="text-2xl font-semibold text-green-700">{successCount}</div>
                    <div className="text-sm text-green-600 mt-1">成功/已跳过</div>
                  </div>
                  <div className="bg-red-50 rounded-xl p-4 border border-red-100">
                    <div className="text-2xl font-semibold text-red-700">{errorCount}</div>
                    <div className="text-sm text-red-600 mt-1">识别失败</div>
                  </div>
                </div>
                
                <div className="space-y-3">
                  <button
                    onClick={downloadAll}
                    disabled={files.length === 0}
                    className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white py-2.5 px-4 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileArchive className="w-4 h-4" />
                    打包下载全部
                  </button>
                  <button
                    onClick={clearAll}
                    className="w-full flex items-center justify-center gap-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 py-2.5 px-4 rounded-xl font-medium transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    清空列表
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col h-[600px]">
              <div className="px-6 py-4 border-b border-gray-200 bg-gray-50/50 flex justify-between items-center">
                <h2 className="font-medium text-gray-900">文件列表 ({files.length})</h2>
              </div>
              
              <div className="flex-1 overflow-y-auto p-4">
                {files.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400">
                    <FileText className="w-12 h-12 mb-3 opacity-20" />
                    <p>暂无文件，请上传</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <AnimatePresence>
                      {files.map((file) => (
                        <motion.div
                          key={file.id}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.95 }}
                          className="group flex items-center gap-4 p-4 rounded-xl border border-gray-100 bg-white hover:border-blue-200 hover:shadow-sm transition-all"
                        >
                          <div className={cn(
                            "flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center",
                            file.status === 'success' ? "bg-green-100 text-green-600" :
                            file.status === 'skipped' ? "bg-blue-100 text-blue-600" :
                            "bg-red-100 text-red-600"
                          )}>
                            {file.status === 'success' && <CheckCircle className="w-5 h-5" />}
                            {file.status === 'skipped' && <CheckCircle className="w-5 h-5" />}
                            {file.status === 'error' && <AlertCircle className="w-5 h-5" />}
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 truncate" title={file.newName}>
                              {file.newName}
                            </p>
                            <p className="text-xs text-gray-500 truncate mt-0.5" title={file.originalName}>
                              原名: {file.originalName}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => openPreview(file)}
                              className="p-2 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="预览"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => downloadFile(file)}
                              className="p-2 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="下载"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => removeFile(file.id)}
                              className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="移除"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {previewFile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={closePreview}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50">
                <h3 className="font-medium text-gray-900 truncate pr-4">{previewFile.newName}</h3>
                <div className="flex items-center gap-4">
                  {numPages > 1 && (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <button 
                        onClick={() => setPageNumber(p => Math.max(1, p - 1))}
                        disabled={pageNumber <= 1}
                        className="p-1 hover:bg-gray-200 rounded disabled:opacity-50"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span>{pageNumber} / {numPages}</span>
                      <button 
                        onClick={() => setPageNumber(p => Math.min(numPages, p + 1))}
                        disabled={pageNumber >= numPages}
                        className="p-1 hover:bg-gray-200 rounded disabled:opacity-50"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  <button
                    onClick={closePreview}
                    className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-200 rounded-lg transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-gray-100 overflow-auto flex items-center justify-center p-4">
                <Document
                  file={previewFile.blob}
                  onLoadSuccess={onDocumentLoadSuccess}
                  options={{
                    cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjs.version}/cmaps/`,
                    cMapPacked: true,
                    standardFontDataUrl: `https://unpkg.com/pdfjs-dist@${pdfjs.version}/standard_fonts/`,
                  }}
                  loading={
                    <div className="flex flex-col items-center justify-center text-gray-500 gap-2">
                      <Loader2 className="w-8 h-8 animate-spin" />
                      <p>正在加载 PDF...</p>
                    </div>
                  }
                  error={
                    <div className="flex flex-col items-center justify-center text-red-500 gap-2">
                      <AlertCircle className="w-8 h-8" />
                      <p>加载 PDF 失败</p>
                    </div>
                  }
                >
                  <Page 
                    pageNumber={pageNumber} 
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    className="shadow-lg"
                    width={Math.min(window.innerWidth * 0.8, 800)}
                  />
                </Document>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
