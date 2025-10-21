require('dotenv').config()
const { google } = require('googleapis')
const TelegramBot = require('node-telegram-bot-api')

// === ИНИЦИАЛИЗАЦИЯ ===
const token = process.env.TELEGRAM_BOT_TOKEN
const spreadsheetId = process.env.SPREADSHEET_ID
if (!token || !spreadsheetId) {
  throw new Error('Не указаны TELEGRAM_BOT_TOKEN или SPREADSHEET_ID в .env')
}

const bot = new TelegramBot(token, { polling: true })

const auth = new google.auth.GoogleAuth({
  keyFile: './google-credentials.json',
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
})
const sheets = google.sheets({ version: 'v4', auth })

// === СОСТОЯНИЯ ПОЛЬЗОВАТЕЛЕЙ ===
const userStates = {}

// === ВОПРОСЫ ОПРОСА ===
const questions = [
  { id: 1, text: 'Фамилия и Имя:', type: 'text' },
  { id: 2, text: 'Дата рождения (в формате ДД.ММ.ГГГГ):', type: 'date' },
  { id: 3, text: 'На каком инструменте играете?', type: 'text' },
  {
    id: 4,
    text: 'Являетесь ли прихожанином какой-либо церкви?',
    type: 'markup',
    options: ['Да', 'Нет'],
  },
  {
    id: 5,
    text: 'Состоите или состояли ли вы в группе прославления?',
    type: 'markup',
    options: ['Да', 'Нет'],
  },
]

// === УТИЛИТЫ ===
const validateDate = (dateString) => {
  const regex = /^\d{2}\.\d{2}\.\d{4}$/
  if (!regex.test(dateString)) return false
  const [day, month, year] = dateString.split('.').map(Number)
  return (
    day >= 1 &&
    day <= 31 &&
    month >= 1 &&
    month <= 12 &&
    year >= 1900 &&
    year <= new Date().getFullYear()
  )
}

// === ОСНОВНЫЕ ФУНКЦИИ ===
async function startSurvey(chatId) {
  userStates[chatId] = { currentQuestion: 1, answers: {} }

  // Отправляем приветствие и ждём завершения
  await bot.sendMessage(
    chatId,
    'Здравствуйте👋! Давайте начнем опрос 📋. Ответьте, пожалуйста, на следующие вопросы:'
  )

  // Отправляем первый вопрос после приветствия
  await askQuestion(chatId)
}

async function askQuestion(chatId) {
  const state = userStates[chatId]
  if (!state) return

  const question = questions[state.currentQuestion - 1]
  if (!question) return

  const options =
    question.type === 'markup'
      ? {
          reply_markup: {
            keyboard: [question.options],
            resize_keyboard: true,
          },
        }
      : { reply_markup: { remove_keyboard: true } }

  await bot.sendMessage(chatId, question.text, options)
}

async function processAnswer(chatId, answer) {
  const state = userStates[chatId]
  if (!state) return

  const currentQ = questions[state.currentQuestion - 1]
  if (!currentQ) return

  // Проверка даты
  if (currentQ.type === 'date' && !validateDate(answer)) {
    return bot.sendMessage(
      chatId,
      '❌ Неверный формат даты. Введите в формате ДД.ММ.ГГГГ (например: 17.04.2025)'
    )
  }

  // Сохраняем ответ
  state.answers[currentQ.id] = answer.trim()

  // Следующий вопрос или завершение
  if (state.currentQuestion < questions.length) {
    state.currentQuestion++
    await askQuestion(chatId)
  } else {
    await finishSurvey(chatId, state.answers)
  }
}

async function finishSurvey(chatId, answers) {
  delete userStates[chatId]

  // Убираем клавиатуру и отправляем финальное сообщение
  await bot.sendMessage(
    chatId,
    '✅ Ваши данные сохранены. Спасибо за участие!❤️',
    {
      reply_markup: { remove_keyboard: true },
    }
  )

  try {
    await saveToGoogleSheets(answers)
  } catch (error) {
    console.error('Ошибка при сохранении в Google Sheets:', error.message)
    bot.sendMessage(
      chatId,
      'Ваши ответы получены, но произошла ошибка при сохранении. Пожалуйста, свяжитесь с @davidyuzhakov'
    )
  }
}

async function saveToGoogleSheets(answers) {
  const values = [
    [
      answers[1] || '',
      answers[2] || '',
      answers[3] || '',
      answers[4] || '',
      answers[5] || '',
    ],
  ]

  const resource = { values }

  const result = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'A1',
    valueInputOption: 'USER_ENTERED',
    resource,
  })

  console.log(
    'Данные сохранены в Google Sheets:',
    result.data.updates?.updatedRows || 0
  )
}

// === ОБРАБОТЧИКИ КОМАНД ===
bot.onText(/\/start/, (msg) => startSurvey(msg.chat.id))

bot.onText(/\/restart/, (msg) => {
  delete userStates[msg.chat.id]
  startSurvey(msg.chat.id)
})

// === ОБРАБОТЧИК СООБЩЕНИЙ ===
bot.on('message', async (msg) => {
  const chatId = msg.chat.id
  const text = msg.text?.trim()

  // Игнорируем команды
  if (!text || text.startsWith('/')) return

  if (userStates[chatId]) {
    await processAnswer(chatId, text)
  } else {
    await bot.sendMessage(
      chatId,
      '👋 Добро пожаловать! Используйте команду /start чтобы начать опрос.'
    )
  }
})

// === ОБРАБОТКА ОШИБОК ===
bot.on('polling_error', (err) => console.error('Ошибка polling:', err.message))

console.log('✅ Бот успешно запущен...')
