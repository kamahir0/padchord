// テスト用の偽の XInput。PADCHORD_FAKE_PAD が指すファイルの内容を、1台目のパッドの状態として返す。
// ファイルの中身: ボタン(16進) 左トリガー 右トリガー
// 中身が違う形か、まだ1度も読めていなければ、つながっていないとみなす。
#include <stdio.h>
#include <windows.h>

typedef struct {
    DWORD packet;
    WORD buttons;
    BYTE left_trigger, right_trigger;
    SHORT sticks[4];
} State;

static DWORD read_pad(DWORD slot, State *state) {
    char path[MAX_PATH];
    if (slot != 0 || !GetEnvironmentVariableA("PADCHORD_FAKE_PAD", path, MAX_PATH)) return ERROR_DEVICE_NOT_CONNECTED;
    static State last;
    static BOOL seen;
    FILE *file = fopen(path, "r");
    // テストがファイルを置き換える一瞬は開けない。切断とみなすと、常駐は1秒待ってから探し直す。
    if (!file && seen) {
        *state = last;
        return ERROR_SUCCESS;
    }
    if (!file) return ERROR_DEVICE_NOT_CONNECTED;
    unsigned buttons = 0, left = 0, right = 0;
    int count = fscanf(file, "%x %u %u", &buttons, &left, &right);
    fclose(file);
    if (count != 3) return ERROR_DEVICE_NOT_CONNECTED;
    *state = (State){.buttons = (WORD)buttons, .left_trigger = (BYTE)left, .right_trigger = (BYTE)right};
    last = *state;
    seen = TRUE;
    return ERROR_SUCCESS;
}

// 本物と同じく、公開された関数は HOME を返さず、100 番だけが返す。
DWORD WINAPI XInputGetState(DWORD slot, State *state) {
    DWORD result = read_pad(slot, state);
    if (result == ERROR_SUCCESS) state->buttons &= ~0x0400;
    return result;
}

DWORD WINAPI XInputGetStateEx(DWORD slot, State *state) { return read_pad(slot, state); }
