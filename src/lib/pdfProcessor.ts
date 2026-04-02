import pako from 'pako';
import * as pdfjsLib from 'pdfjs-dist';

// Use local worker URL to avoid unpkg CDN blocking issues
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url
).toString();

export interface InvoiceData {
  date: string | null;
  trainNumber: string | null;
  boardingStation: string | null;
  destinationStation: string | null;
}

function findStreams(uint8Array: Uint8Array): Uint8Array[] {
  const streams: Uint8Array[] = [];
  let i = 0;
  while (i < uint8Array.length - 6) {
    if (uint8Array[i] === 115 && 
        uint8Array[i+1] === 116 && 
        uint8Array[i+2] === 114 && 
        uint8Array[i+3] === 101 && 
        uint8Array[i+4] === 97 && 
        uint8Array[i+5] === 109) {
      
      i += 6;
      while (i < uint8Array.length && (uint8Array[i] === 13 || uint8Array[i] === 10)) {
        i++;
      }
      const start = i;
      
      let end = -1;
      while (i < uint8Array.length - 9) {
        if (uint8Array[i] === 101 && 
            uint8Array[i+1] === 110 && 
            uint8Array[i+2] === 100 && 
            uint8Array[i+3] === 115 && 
            uint8Array[i+4] === 116 && 
            uint8Array[i+5] === 114 && 
            uint8Array[i+6] === 101 && 
            uint8Array[i+7] === 97 && 
            uint8Array[i+8] === 109) {
          end = i;
          break;
        }
        i++;
      }
      
      if (end !== -1) {
        let actualEnd = end;
        while (actualEnd > start && (uint8Array[actualEnd - 1] === 13 || uint8Array[actualEnd - 1] === 10)) {
          actualEnd--;
        }
        streams.push(uint8Array.subarray(start, actualEnd));
        i = end + 9;
      }
    } else {
      i++;
    }
  }
  return streams;
}

const extractTag = (str: string, tagName: string) => {
  const regex = new RegExp(`(?:<[^>]*?:${tagName}[^>]*>|<${tagName}[^>]*>)([^<]+)</`);
  const match = str.match(regex);
  return match ? match[1].trim() : null;
};

export async function extractInvoiceData(buffer: ArrayBuffer): Promise<InvoiceData> {
  const data: InvoiceData = {
    date: null,
    trainNumber: null,
    boardingStation: null,
    destinationStation: null
  };

  const uint8Array = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const utf8String = decoder.decode(uint8Array);

  let xmlContent = '';

  // Strategy B: Raw binary search
  if (utf8String.includes('TravelDate') || utf8String.includes('StationTrainCode')) {
    xmlContent = utf8String;
  } else {
    // Strategy A: Zlib streams
    const streams = findStreams(uint8Array);
    for (const stream of streams) {
      try {
        const decompressed = pako.inflate(stream);
        const decompressedStr = decoder.decode(decompressed);
        if (decompressedStr.includes('TravelDate') || decompressedStr.includes('StationTrainCode')) {
          xmlContent = decompressedStr;
          break;
        }
      } catch (e) {
        // Ignore decompression errors
      }
    }
  }

  if (xmlContent) {
    const rawDate = extractTag(xmlContent, 'TravelDate');
    if (rawDate) data.date = rawDate.replace(/-/g, '');
    
    data.trainNumber = extractTag(xmlContent, 'StationTrainCode');
    data.boardingStation = extractTag(xmlContent, 'BoardingStationName');
    data.destinationStation = extractTag(xmlContent, 'DestinationStationName');
  }

  // Strategy C: PDF.js text extraction fallback
  if (!data.date || !data.trainNumber || !data.boardingStation || !data.destinationStation) {
    try {
      // Removed standardFontDataUrl to avoid trailing slash issues.
      // Chinese invoices embed their fonts, so standard fonts are rarely needed.
      const loadingTask = pdfjsLib.getDocument({ data: uint8Array });
      const pdf = await loadingTask.promise;
      const page = await pdf.getPage(1);
      const textContent = await page.getTextContent();
      
      // Join without spaces and remove all whitespace for robust matching
      const fullText = textContent.items.map((item: any) => item.str).join('');
      const cleanText = fullText.replace(/\s+/g, '');

      if (!data.date) {
        // Match 202X年X月X日 or 202X-X-X
        const dateMatch = cleanText.match(/202[0-9][年\-]?[0-9]{2}[月\-]?[0-9]{2}/);
        if (dateMatch) {
          data.date = dateMatch[0].replace(/[年月日\-]/g, '');
        }
      }

      if (!data.trainNumber) {
        // Extract all alphanumeric blocks
        const alphaNumBlocks = Array.from(cleanText.matchAll(/[A-Za-z0-9]+/g)).map(m => m[0]);
        // Find the one that looks exactly like a train number
        const train = alphaNumBlocks.find(s => /^[GDCZTKYS]\d{1,4}$/i.test(s));
        if (train) {
          data.trainNumber = train.toUpperCase();
        }
      }

      if (!data.boardingStation || !data.destinationStation) {
        // Find all words ending with "站"
        const stationMatches = cleanText.match(/[\u4e00-\u9fa5]{1,10}站/g);
        if (stationMatches && stationMatches.length >= 2) {
          if (!data.boardingStation) data.boardingStation = stationMatches[0];
          if (!data.destinationStation) data.destinationStation = stationMatches[1];
        }
      }
    } catch (e) {
      console.error("PDF.js extraction failed:", e);
    }
  }

  return data;
}
