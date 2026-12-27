fintrace tracks your money one pay cycle at a time. Each Fund is a wallet or bank account. Each Budget is like an envelope your money is set aside in, like Meal or Fuel.

## Words used in the app

- **Cycle**: the days from one pay day to the day before the next.
- **Fund**: where money sits, like Cash, a bank or an e-wallet.
- **Budget**: what money is set aside for. New money lands in **Unallocated** until you allocate it.
- **Usable funds**: money in the Funds marked usable, minus each one's minimum balance and what your savings Budgets hold there.
- **Needs or Wants**: a label on each spend, used by Analytics.

## Start your first cycle

1. Open **Cycles** from the menu.
2. Check the start date. It is your last pay day.
3. Tap **Start cycle**.

To change which Funds count as usable, or a Fund's minimum balance, open **Settings › Funds**.

## Record a transaction

1. Tap **Record** button at the bottom right of any screen, or press `R` on a keyboard.
2. Type the item, like "Lunch". Pick a suggestion to fill in everything from last time.
3. Type the amount. Shorthand works: `50rb` or `50k` is 50.000, `1,5jt` or `1,5m` is 1.500.000.
4. Pick the type: Expense, Income, Saving or Transfer.
5. Check **Paid from** and **Paid into**.
6. Tap **Save**.

A toast appears with **Undo** if you made a mistake. Tap **Save & add another**, or press `Ctrl` + `Enter`, to record the next one straight away.

### Optional details

Tap **More** for the date, Budget, category, quantity, discount, location, tags and note. Leave them empty and the app uses today, the category's usual Budget and quantity 1.

### Repeat a transaction fast

Under the item field, **Record again** lists recent items. Tap one, check the amount and save.

### Offline

With no connection, records are saved on your phone and sent once you are back online.

## Record several at once

For a receipt, or a few days of spending at once. This needs a bigger screen, like a laptop.

1. Open **Transactions** and tap **Batch** in the quick entry row.
2. Set the date and the default Fund. Every row uses them.
3. Fill one row per record: type, item, amount, and a category or Budget if you like. A row's Fund can differ from the default.
4. Press `Enter` on the last row to add another.
5. Check the total at the bottom, then tap **Save all**.

All rows are saved together, or none if one has a mistake. The message names the row to fix. **Undo** in the toast removes the whole batch.

### Paste a list

Tap **Paste** and put one record per line, like `Nasi goreng 25rb` or `-15k mama lika`. The amount can come before or after the item.

Add a category, Budget and Fund after the amount, separated by `;` or tabs: `Kopi; 18k; Coffee; Meal; Cash`. A list copied from a spreadsheet works as is.

Start a line with a sign to set its type:

- `-` or no sign: Expense
- `+`: Income, like `+Salary 5jt`
- `~`: Saving
- `=`: Transfer

A transfer lists Funds instead of a category. `=Top up; 100k; Gopay` moves money from the default Fund into Gopay. `=Move; 1jt; Jago; Cash` moves it from Jago into Cash.

Fund, category and Budget names are matched to yours, so `Mael` still finds Meal. A guessed or unknown name is tinted, so check it before saving. An unknown Fund must be picked by hand. An unknown category or Budget saves as empty. Nothing new is created from a paste.

Amounts use a comma for decimals: `30,08k`, not `30.08k`. The app suggests the fix if you type a dot.

## Fill your Budgets

Income lands in **Unallocated**. Move it into Budgets so each one shows what you can still spend.

1. Open **Budgets**.
2. Tap **Allocate**.
3. Type the amount.
4. Pick the **From Budget** (usually Unallocated) and the **To Budget**.
5. Save. Undo is in the toast.

A Budget that goes below zero shows in red.

### Savings

Turn on **Savings Budget** for a Budget in **Settings › Budgets** to keep savings in it, like Tuition in a Jago pocket. You can also give it a goal amount and a date to reach it by. Savings Budgets show in their own list on **Budgets**, with progress toward the goal and about how much to put in each month. Usable funds leaves their money out.

To save, record a **Saving** and pick the savings Budget under **More › Goes into**. The money stays in the Fund it came from and moves out of its Budget, Unallocated by default. In the quick entry row on Transactions, the second Fund cell offers the same choice. Pick **Leaves your Funds** when it really goes elsewhere, like a broker you don't track as a Fund. Allocating into a savings Budget works too, and Analytics counts both as saved.

## Plan the cycle

1. Open **Plan**.
2. Tap **Add item** for each income and bill you expect, or copy the last cycle's plan and adjust it.
3. Read the running total to see what should be left at the end.

Plan items show up as suggestions when you record, so paying a planned bill takes a couple of taps.

## Fix or find a transaction

1. Open **Transactions**.
2. Filter by cycle, type, Fund, Budget, category or tag, or search the item, location or note.
3. Tap a row to edit it. Its menu also has duplicate and delete.

Transactions in a closed cycle can't be changed.

Rows without a category show as **Uncategorised** in Analytics, where you can categorise them later.

## Reconcile a Fund

Do this when the app and your real balance might differ.

1. Open **Reconcile**.
2. Count what is really in the Fund, type it under that Fund and save. For Cash, **Count notes and coins** adds the notes up for you.
3. A Fund that doesn't match shows how much is **more** or **short**.
4. Tap **Adjust** to record the difference so the app matches your count.

## Close a cycle on pay day

1. Open **Cycles**.
2. Check the **Next pay date**. Pay days can move, so change it if needed.
3. Tap **Close cycle**, then **Close it**.

Closing locks the cycle. Every Fund and Budget balance carries into the new cycle, and the plan is copied. This can't be undone.

## Borrows and Wishlist

### Borrows

Record money you lend or borrow on **Borrows**. Pick **Money out** for lending, paying a bill for someone, or paying back. Pick **Money in** for borrowing or being paid back. Each person shows what they still owe.

Pick a **Fund** and the money leaves or reaches it right away, from or into the Budget you choose (Unallocated if you don't). It doesn't count as spending or income. Leave the Fund on **None** to keep only the tally.

When someone pays you back, fintrace returns the money to the Budgets it was lent from, oldest loan first. You can change the amounts before saving. For a single item, open its ⋯ menu and pick **Paid back**: it fills in what is still owed on it and today, and you can lower the amount or change the date. To fix a borrow, pick **Edit** in the same menu. The person and direction stay as they are. These records show on Transactions as **Borrows**.

### Wishlist

Add things you want to buy on **Wishlist**, with a priority. When you buy one, tap **Buy**. It opens Record already filled in.

## Settings

- **General**: default pay day, theme, reminders and keyboard shortcuts.

### Reminders

The Overview lists what needs doing: days with nothing recorded, Funds not counted lately, and savings goals past their date. Tap one to go there. In **Settings › Reminders**, pick after how many days with no records, how often to count Funds, and the hour. Before you close a cycle, Close cycle lists Funds not counted that cycle, or not matching their last count.

To get them on your phone too, turn on **Remind me on this device** on each phone or computer. You get at most one a day, at your hour, and only when something is due. On an iPhone, first open fintrace in Safari, tap Share, then **Add to Home Screen**, and turn it on from there (iOS 16.4 or later).
- **Funds**, **Budgets**, **Categories**: add, rename, recolour or archive. Archived items stay in old records but leave Record and the Overview.
- **Account**: your username and password. Tap your name at the bottom of the menu.
