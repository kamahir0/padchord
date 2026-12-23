// テスト用の偽の schtasks。Wine のものは登録内容を一部捨て、/Run もできない。
// 渡された引数と登録内容を C:\padchord-test に残し、/Run で登録されたプログラムを起動する。
// PADCHORD_FAKE_RUN_FAILS があれば、/Run は成功と返すだけで起動しない。
// 引数なしで動かすと、ずっと待つ。開いたままの設定画面の代わりに使う。
#include <stdio.h>
#include <string.h>
#include <wchar.h>
#include <windows.h>

#define TASK L"C:\\padchord-test\\task.xml"

static int run_task(void) {
    static wchar_t text[8192];
    FILE *file = _wfopen(TASK, L"rb");
    if (!file) return 1;
    size_t length = fread(text, sizeof *text, 8191, file);
    fclose(file);
    text[length] = 0;
    wchar_t *command = wcsstr(text, L"<Command>");
    wchar_t *end = command ? wcsstr(command, L"</Command>") : NULL;
    if (!end) return 1;
    *end = 0;
    STARTUPINFOW startup = {.cb = sizeof startup};
    PROCESS_INFORMATION process;
    return !CreateProcessW(NULL, command + wcslen(L"<Command>"), NULL, NULL, FALSE, 0, NULL, NULL, &startup, &process);
}

int wmain(int argc, wchar_t **argv) {
    if (argc == 1) Sleep(INFINITE);
    FILE *log = _wfopen(L"C:\\padchord-test\\schtasks.log", L"a");
    if (log) {
        for (int i = 1; i < argc; i++) fwprintf(log, i + 1 < argc ? L"%ls " : L"%ls\n", argv[i]);
        fclose(log);
    }
    if (!wcscmp(argv[1], L"/Run")) return _wgetenv(L"PADCHORD_FAKE_RUN_FAILS") ? 0 : run_task();
    if (!wcscmp(argv[1], L"/Delete")) return !DeleteFileW(TASK);
    if (!wcscmp(argv[1], L"/Create")) {
        for (int i = 2; i + 1 < argc; i++)
            if (!wcscmp(argv[i], L"/XML")) return !CopyFileW(argv[i + 1], TASK, FALSE);
        return 1;
    }
    return 0;
}
