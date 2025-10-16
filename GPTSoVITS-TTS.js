
const ttsButtonHtml = SillyTavern.isMobile()
  ? `<div class="tts_button mes_button interactable" style="display: inline-flex" tabindex="0" role="button">
  <i class="fas fa-bullhorn" data-id="icon" title="朗读"></i>
</div>`
  : `<div class="tts_button mes_button interactable" style="display: inline-flex; overflow: hidden;" tabindex="0" role="button">
  <i class="fas fa-bullhorn" data-id="icon" title="朗读"></i>
</div>`;

if ($('.tts_button').length === 0) {
  $('.mes_buttons').each(function () {
    $(this).children().eq(-1).before(ttsButtonHtml);
  });
}

const checkLink = async function (url) {
  try {
    const response = await fetch(url, {
      method: 'GET',
    });
    if (!response.ok) {
      throw new Error(response);
    }
    toastr.success(`GPT-SoVITS: ${setting.tts_url} 连接成功！`);
  } catch (error) {
    toastr.error(`${error}`, `GPT-SoVITS: ${setting.tts_url} 连接失败！`);
  }
};
checkLink(setting.tts_url + '/api');

//添加按钮样式
eventOn(tavern_events.CHAT_CHANGED, () => {
  const icon = $('[data-id="icon"]');
  if (!icon.attr('style')) {
    const chat = SillyTavern.chat;
    const audioIndeces = [];
    chat.forEach((chat, i) => {
      if ('audio_data' in chat) {
        audioIndeces.push(i + 1);
      }
    });
    audioIndeces.forEach(audioIndeces => {
      icon.eq(audioIndeces).attr({ style: `color: ${setting.icon_color};`, title: '点击播放' });
    });
  }
});

//配置映射
function getTTSConfig(speaker) {
  return characterConfig[speaker] || characterConfig.default;
}

async function generateAudio(index, icon, chat) {
  const text = setting.quoted_text_only
    ? $(`[data-mesid="${index - 1}"]`)
        .eq(index)
        .find('q')
        .text()
        .trim()
    : $(`[data-mesid="${index - 1}"]`)
        .text()
        .trim();
  if (!text) {
    throw new Error('GPT-SoVITS: 文本内容为空！');
  }
  icon.attr({ class: 'fas fa-spinner fa-spin', title: '正在生成...' });
  chat.audio_data = await callAPI(ttsConfig.default, text);
  SillyTavern.saveChat();
  (chat.audio = new Audio(chat.audio_data)).play();
  icon.attr({ class: 'fas fa-volume-up', style: `color: ${setting.icon_color};`, title: '正在播放' });
  chat.audio.onended = () => {
    icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
    if (setting.continues_play) {
      continuesPlay(index);
    }
  };
}

//多人模式
async function multiplayerGenerataAudio(icon, chat) {
  icon.attr({ class: 'fas fa-circle-notch fa-spin', title: '流式生成...' });
  const text = chat.mes.trim();
  if (!text) {
    throw new Error('GPT-SoVITS: 文本内容为空！');
  }
  const segmentText = await streamingTextProcess(text);
  const n = segmentText.length;
  chat.audio_data = [];
  chat.play_list = [];
  Object.defineProperties(chat.play_list, {
    isPlaying: {
      value: false,
      writable: true,
    },
    currentIndex: {
      value: 0,
      writable: true,
    },
  });
  for (let i = 0; i < n; i++) {
    const currentIndex = i;
    const speaker = segmentText[i].speaker;
    const config = getTTSConfig(speaker);
    try {
      chat.audio_data[i] = await callAPI(config, segmentText[i].text);
      if (!chat.audio_data[i]) {
        throw new Error();
      }
    } catch (error) {
      icon.attr({ class: 'fas fa-bullhorn', title: '生成音频' });
      throw new Error(`${error}: 第 ${i} 段音频生成失败`);
    }
    //创建实例并添加监听
    const audioInstance = new Audio(chat.audio_data[i]);
    audioInstance.onended = () => {
      if (currentIndex < chat.play_list.length - 1) {
        chat.play_list.currentIndex = currentIndex + 1;
        chat.play_list[currentIndex + 1].play();
      } else if (currentIndex === n - 1) {
        chat.play_list.isPlaying = false;
        chat.play_list.currentIndex = 0;
        icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
        if (setting.continues_play) {
          continuesPlay(index);
        }
      } else {
        chat.play_list.isPlaying = false;
      }
    };
    chat.play_list[i] = audioInstance;
    if (setting.streaming && !chat.play_list.isPlaying) {
      chat.play_list.isPlaying = true;
      chat.play_list[i].play();
      chat.play_list.currentIndex = i;
    } else if (!setting.streaming && i === n - 1) {
      // 非流式模式，等所有生成完成后播放
      chat.play_list.isPlaying = true;
      chat.play_list[0].play();
      chat.play_list.currentIndex = 0;
    }
  }
  SillyTavern.saveChat();
  icon.attr({ class: 'fas fa-bullhorn', style: `color: ${setting.icon_color};`, title: '点击播放' });
}

//流式文本处理
function streamingTextProcess(TEXT) {
  const preprocessedText = TEXT.replace('<StatusPlaceHolderImpl/>', '');
  const regex = /<([^>]*)>([^<\n]*)<\/\1>/g;
  const segments = [];
  let lastIndex = 0;
  let match;
  regex.lastIndex = 0;
  while ((match = regex.exec(preprocessedText)) !== null) {
    const [_, speaker, dialogueText] = match;
    const beforeMatch = preprocessedText.slice(lastIndex, match.index).trim();
    if (setting.quoted_text_only && beforeMatch) {
      segments.push({
        speaker: 'narrator',
        text: beforeMatch,
      });
    }
    segments.push({
      speaker: speaker.trim(),
      text: dialogueText.trim(),
    });
    lastIndex = regex.lastIndex;
  }
  const remainingText = preprocessedText.slice(lastIndex).trim();
  if (setting.quoted_text_only && remainingText) {
    segments.push({
      speaker: 'narrator',
      text: remainingText,
    });
  }
  return segments;
}

//音频列表实例
function audioPlayListInstance(chat) {
  chat.play_list = [];
  Object.defineProperties(chat.play_list, {
    isPlaying: {
      value: false,
      writable: true,
    },
    currentIndex: {
      value: 0,
      writable: true,
    },
  });
  chat.audio_data.forEach((audio_data, i) => {
    const currentIndex = i;
    const audioInstance = new Audio(audio_data);
    audioInstance.onended = () => {
      if (currentIndex < chat.play_list.length - 1) {
        chat.play_list.currentIndex = currentIndex + 1;
        chat.play_list[currentIndex + 1].play();
      } else {
        chat.play_list.isPlaying = false;
        chat.play_list.currentIndex = 0;
        icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
        if (setting.continues_play) {
          continuesPlay(nextIndex);
        }
      }
    };
    chat.play_list[i] = audioInstance;
  });
}

//长按重新生成
let pressTimer;
let isLongPress = false;
const LONG_PRESS_THRESHOLD = 300;
$('#chat').on('touchstart mousedown', '.tts_button', function (event) {
  event.preventDefault();
  isLongPress = false;
  const self = this;
  pressTimer = setTimeout(async function () {
    isLongPress = true;
    const ttsButton = $('.tts_button');
    const index = ttsButton.index(self);
    const button = ttsButton.eq(index);
    const icon = button.find('i');
    const chat = SillyTavern.chat[index - 1];
    try {
      button.prop('disabled', true);
      if (setting.multiplayer) {
        await multiplayerGenerataAudio(icon, chat);
      } else {
        await generateAudio(index, icon, chat);
      }
      button.prop('disabled', false);
    } catch (error) {
      toastr.error(`${error}`);
      icon.attr({ class: 'fas fa-bullhorn', title: '生成音频' });
      button.prop('disabled', false);
    }
  }, LONG_PRESS_THRESHOLD);
});

//左键交互
$('#chat').on('touchend mouseup', '.tts_button', async function (event) {
  clearTimeout(pressTimer);
  if (isLongPress) {
    event.stopImmediatePropagation();
    return;
  }
  const ttsButton = $('.tts_button');
  const index = ttsButton.index(this);
  const button = ttsButton.eq(index);
  const icon = button.find('i');
  const chat = SillyTavern.chat[index - 1];
  if (!chat.audio_data || Object.keys(chat.audio_data).length === 0) {
    try {
      button.prop('disabled', true);
      if (setting.multiplayer) {
        await multiplayerGenerataAudio(icon, chat);
      } else {
        await generateAudio(index, icon, chat);
      }
      button.prop('disabled', false);
    } catch (error) {
      toastr.error(`${error}`);
      icon.attr({ class: 'fas fa-bullhorn', title: '生成音频' });
      button.prop('disabled', false);
    }
  } else {
    //已经生成，点击交互
    try {
      if (Array.isArray(chat.audio_data)) {
        if (!chat.play_list[0] || Object.prototype.toString.call(chat.play_list[0]) !== '[object HTMLAudioElement]') {
          audioPlayListInstance(chat);
        }
        const currentIndex = chat.play_list.currentIndex;
        if (chat.play_list.isPlaying) {
          chat.play_list.isPlaying = false;
          chat.play_list[currentIndex].pause();
          icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
        } else {
          chat.play_list.isPlaying = true;
          chat.play_list[currentIndex].play();
          icon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
        }
        //非多人模式点击交互
      } else {
        if (!chat.audio || Object.prototype.toString.call(chat.audio) !== '[object HTMLAudioElement]') {
          chat.audio = new Audio(chat.audio_data);
          chat.audio.onended = () => {
            icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
            if (setting.continues_play) {
              continuesPlay(index);
            }
          };
        }
        if (chat.audio.paused) {
          chat.audio.play();
          icon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
        } else {
          chat.audio.pause();
          icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
        }
      }
    } catch (error) {
      toastr.error(`${error}`, '音频播放失败！');
      icon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
    }
  }
});

// //右键重新生成
// $('#chat').on('contextmenu', '.tts_button', async function regenerateAudio() {
//   event.preventDefault();
//   const ttsButton = $('.tts_button');
//   const index = ttsButton.index(this);
//   const button = ttsButton.eq(index);
//   const icon = button.find('i');
//   const chat = SillyTavern.chat[`${index - 1}`];
//   try {
//     button.prop('disabled', true);
//     if (setting.multiplayer) {
//       await multiplayerGenerataAudio(icon, chat);
//     } else {
//       await generateAudio(index, icon, chat);
//     }
//     button.prop('disabled', false);
//   } catch (error) {
//     toastr.error(`${error}`, '音频生成失败！');
//     icon.attr({ class: 'fas fa-bullhorn', title: '生成音频' });
//     button.prop('disabled', false);
//   }
// });

//自动生成
if (setting.auto_generate) {
  eventOn(tavern_events.GENERATION_ENDED, async function autoGenerate() {
    const index = SillyTavern.chat.length;
    const button = $('.tts_button').eq(index);
    const icon = button.find('i');
    const chat = SillyTavern.chat[index - 1];
    try {
      button.prop('disabled', true);
      if (setting.multiplayer) {
        await multiplayerGenerataAudio(icon, chat);
      } else {
        await generateAudio(index, icon, chat);
      }
      button.prop('disabled', false);
    } catch (error) {
      toastr.error(`${error}`);
      icon.attr({ class: 'fas fa-bullhorn', title: '生成音频' });
      button.prop('disabled', false);
    }
  });
}

//自动连播
function continuesPlay(index) {
  const Chat = SillyTavern.chat;
  const nextIndex = (() => {
    const n = Chat.length;
    for (let i = index; i < n; i++) {
      if (Chat[i].audio_data) {
        return i + 1;
      }
    }
    return -1;
  })();
  if (nextIndex !== -1) {
    const nextChat = Chat[nextIndex - 1];
    const nextIcon = $('[data-id="icon"]').eq(nextIndex);
    if (Array.isArray(nextChat.audio_data)) {
      if (
        !nextChat.play_list[0] ||
        Object.prototype.toString.call(nextChat.play_list[0]) !== '[object HTMLAudioElement]'
      ) {
        audioPlayListInstance(nextChat);
        nextChat.play_list.isPlaying = true;
        nextChat.play_list[0].play();
        nextIcon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
      } else {
        nextChat.play_list.isPlaying = true;
        nextChat.play_list.currentIndex = 0;
        nextChat.play_list[0].play();
        nextIcon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
      }
    } else {
      if (!nextChat.audio || Object.prototype.toString.call(nextChat.audio) !== '[object HTMLAudioElement]') {
        nextChat.audio = new Audio(nextChat.audio_data);
        nextChat.audio.onended = () => {
          nextIcon.attr({ class: 'fas fa-bullhorn', title: '点击播放' });
          if (setting.continues_play) {
            continuesPlay(nextIndex);
          }
        };
        nextChat.audio.play();
        nextIcon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
      } else {
        nextChat.audio.play();
        nextIcon.attr({ class: 'fas fa-volume-up', title: '正在播放' });
      }
    }
  }
}

//请求API
const callAPI = async function (config, TEXT) {
  const ttsUrl = setting.tts_url + `/infer_classic`;
  try {
    const requestConfig = {
      ...config,
      text: TEXT,
    };
    const response = await fetch(ttsUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(requestConfig),
    });
    const data = await response.json();
    return data.audio_url;
  } catch (error) {
    throw new Error(error);
  }
};

//清理数据
$('pagehide', () => {
  const n = SillyTavern.chat.length;
  for (let i = 0; i < n; i++) {
    SillyTavern.chat[i].audio = undefined;
    SillyTavern.chat[i].play_list = [];
  }
});
