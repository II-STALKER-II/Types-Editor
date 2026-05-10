const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
const iconPath = path.join(__dirname, 'assets', 'app-icon.ico');

app.setAppUserModelId('com.kryptonite21.dayz-types-editor-v2');

async function sendFileToRenderer(filePath) {
  const content = await fs.promises.readFile(filePath, 'utf8');
  mainWindow.webContents.send('file-opened', { content, filePath });
}

async function findXMLFiles(folderPath) {
  const files = [];
  let entries = [];
  try {
    entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const fullPath = path.join(folderPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findXMLFiles(fullPath)));
    } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.xml') {
      files.push(fullPath);
    }
  }
  return files;
}

function safeOutputPath(folderPath, relativePath) {
  const cleaned = String(relativePath || '').replace(/^[\\/]+/, '');
  const target = path.resolve(folderPath, cleaned);
  const root = path.resolve(folderPath);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Unsafe export path: ${relativePath}`);
  }
  return target;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'DayZ Types Editor V2',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    backgroundColor: '#111827',
    show: false
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => { mainWindow.show(); });

  const menu = Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Open types.xml or classnames.txt\u2026', accelerator: 'CmdOrCtrl+O', click: async () => {
          const r = await dialog.showOpenDialog(mainWindow, { title: 'Open types.xml or classnames.txt', filters: [{ name: 'XML or TXT Files', extensions: ['xml', 'txt'] }, { name: 'XML Files', extensions: ['xml'] }, { name: 'Text Files', extensions: ['txt'] }, { name: 'All Files', extensions: ['*'] }], properties: ['openFile'] });
          if (!r.canceled && r.filePaths.length > 0) {
            try {
              await sendFileToRenderer(r.filePaths[0]);
            } catch (error) {
              dialog.showErrorBox('Open failed', error.message);
            }
          }
        }
      },
      { label: 'Save types.xml\u2026', accelerator: 'CmdOrCtrl+S', click: () => { mainWindow.webContents.send('request-save'); } },
      { label: 'Open folder of XML files\u2026', click: () => { mainWindow.webContents.send('request-open-folder'); } },
      { type: 'separator' },
      { role: 'quit', label: 'Exit' }
    ]},
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn', accelerator: 'CmdOrCtrl+=' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Developer', submenu: [{ role: 'toggleDevTools' }] }
  ]);
  Menu.setApplicationMenu(menu);
}

ipcMain.handle('save-file-dialog', async (event, { content, defaultName, filters }) => {
  try {
    const r = await dialog.showSaveDialog(mainWindow, {
      title: 'Save file',
      defaultPath: defaultName || 'types.xml',
      filters: Array.isArray(filters) && filters.length > 0
        ? filters
        : [{ name: 'XML Files', extensions: ['xml'] }, { name: 'All Files', extensions: ['*'] }]
    });
    if (!r.canceled && r.filePath) {
      fs.writeFileSync(r.filePath, content, 'utf8');
      return { success: true, filePath: r.filePath };
    }
    return { success: false };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('open-file-dialog', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Open types.xml or classnames.txt',
      filters: [{ name: 'XML or TXT Files', extensions: ['xml', 'txt'] }, { name: 'XML Files', extensions: ['xml'] }, { name: 'Text Files', extensions: ['txt'] }, { name: 'All Files', extensions: ['*'] }],
      properties: ['openFile']
    });
    if (!r.canceled && r.filePaths.length > 0) {
      const filePath = r.filePaths[0];
      return { content: await fs.promises.readFile(filePath, 'utf8'), filePath };
    }
    return null;
  } catch (error) {
    return { error: error.message };
  }
});

ipcMain.handle('open-folder-dialog', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Open folder containing types XML files',
      properties: ['openDirectory']
    });
    if (r.canceled || r.filePaths.length === 0) return null;

    const folderPath = r.filePaths[0];
    const xmlPaths = (await findXMLFiles(folderPath)).sort((a, b) => a.localeCompare(b));
    const files = [];
    const batchSize = 12;
    for (let i = 0; i < xmlPaths.length; i += batchSize) {
      const batch = await Promise.all(xmlPaths.slice(i, i + batchSize).map(async (filePath) => ({
        filePath,
        name: path.basename(filePath),
        relativePath: path.relative(folderPath, filePath),
        content: await fs.promises.readFile(filePath, 'utf8')
      })));
      files.push(...batch);
    }

    return { folderPath, files };
  } catch (error) {
    return { error: error.message };
  }
});

ipcMain.handle('export-folder-dialog', async (event, { files }) => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose folder to export XML files',
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || r.filePaths.length === 0) return { success: false };

    const folderPath = r.filePaths[0];
    const outputFiles = Array.isArray(files) ? files : [];
    let count = 0;

    for (const file of outputFiles) {
      const name = file.relativePath || file.fileName || `types-${count + 1}.xml`;
      const targetPath = safeOutputPath(folderPath, name);
      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(targetPath, file.content || '', 'utf8');
      count += 1;
    }

    return { success: true, folderPath, count };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
