/*
 * Gullydeckel without its opening book: the book code, src/book.c, is mostly Robert Hyatt's from Crafty, under
 * Crafty's terms, so this folder drops it and builds this file in its place in both builds. Neither build has a book
 * file, so the engine plays as it does when book.bin is missing. This file is under Gullydeckel's license, the GNU
 * General Public License, as the rest of this folder.
 */
#include <stdio.h>

#include "chess.h"
#include "book.h"

FILE *book_file = NULL;
struct bookstat_tag bookstat;

/* not in the book: the search chooses the move */
int
book(void)
{
  return 0;
}

/* no book can be opened */
int
book_open(const char *bookname, FILE **f)
{
  (void) bookname;
  *f = NULL;
  return 0;
}

/* no book can be built */
void
book_up(char *output_filename)
{
  (void) output_filename;
  printf("No book support in this build.\n");
}
