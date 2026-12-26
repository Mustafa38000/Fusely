// Explorer file transfers run on the WebView UI thread (an OLE STA).
use std::path::Path;
use shell_win::{
    core::{HSTRING, Result, Error},
    Win32::{
        Foundation::{HWND, TRUE, GlobalFree},
        System::{
            Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL},
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
            Ole::{OleInitialize, OleUninitialize, OleSetClipboard, OleFlushClipboard,
                  ReleaseStgMedium, DROPEFFECT_MOVE},
        },
        UI::Shell::{BHID_DataObject, IShellItem, IShellItemArray, SHCreateItemFromParsingName,
                    SHCreateShellItemArrayFromShellItem, SHDoDragDrop},
    },
};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) { unsafe { OleUninitialize() } }
}

pub fn transfer(path: &Path, owner: Option<isize>) -> Result<()> {
    let name = HSTRING::from(path.as_os_str());
    let format = clipboard_win::raw::register_format("Preferred DropEffect")
        .ok_or_else(Error::from_win32)?;
    unsafe {
        OleInitialize(None)?;
        let _apartment = Apartment;
        let item: IShellItem = SHCreateItemFromParsingName(&name, None)?;
        let array: IShellItemArray = SHCreateShellItemArrayFromShellItem(&item)?;
        let data: IDataObject = array.BindToHandler(None, &BHID_DataObject)?;
        let fmt = FORMATETC {
            cfFormat: format.get() as u16, ptd: std::ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0 as u32, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32,
        };
        let storage = GlobalAlloc(GMEM_MOVEABLE, std::mem::size_of::<u32>())?;
        let ptr = GlobalLock(storage).cast::<u32>();
        if ptr.is_null() {
            let err = Error::from_win32();
            let _ = GlobalFree(storage);
            return Err(err);
        }
        ptr.write(DROPEFFECT_MOVE.0);
        let _ = GlobalUnlock(storage);
        let mut medium = STGMEDIUM {
            tymed: TYMED_HGLOBAL.0 as u32,
            u: STGMEDIUM_0 { hGlobal: storage },
            pUnkForRelease: std::mem::ManuallyDrop::new(None),
        };
        // Explorer takes ownership on success. Release storage only if it declined.
        let assigned = data.SetData(&fmt, &medium, TRUE);
        if assigned.is_err() { ReleaseStgMedium(&mut medium); }
        assigned?;
        if let Some(hwnd) = owner {
            // The shell negotiates a move with Explorer. Never unlink on cancel or copy.
            SHDoDragDrop(HWND(hwnd), &data, None, DROPEFFECT_MOVE)?;
        } else {
            OleSetClipboard(&data)?;
            OleFlushClipboard()?;
        }
        Ok(())
    }
}

